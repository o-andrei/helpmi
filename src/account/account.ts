import { type Browser, createPkce } from "../ai/browserSignIn";
import type { Db } from "../db/db";
import { getSettings, saveSettings } from "../db/settings";
import type { Crypto } from "./crypto";
import { forgetSync, removeLocalData, type SyncOutcome, syncData } from "./engine";
import { type Provider, providerUrl, type Server, ServerError, type Session, SignedOutError } from "./server";

/** The password was right, and the account also wants a code from the authenticator app. */
export class NeedsCodeError extends Error {
  constructor() {
    super("Type the code from your authenticator app.");
  }
}

const MIN_PASSWORD = 12;

/** Says what is wrong with a new password. The server only ever sees a hash, so it cannot check this. */
export function passwordProblem(password: string, email: string): string {
  if (password.length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters. A few random words work well.`;
  if (new Set(password.toLowerCase()).size < 6) return "This password repeats too much to be safe.";
  const name = email.split("@")[0].toLowerCase();
  if (name.length > 3 && password.toLowerCase().includes(name)) return "Do not use your email in your password.";
  return "";
}

const clean = (email: string) => email.trim().toLowerCase();

/** A sync that is still running could otherwise bring data back after signing out removed it. */
function oneAtATime<T extends object>(actions: T): T {
  let last: Promise<unknown> = Promise.resolve();
  const wrap = (action: (...args: unknown[]) => Promise<unknown>) => (...args: unknown[]) => {
    const run = last.then(() => action(...args));
    last = run.catch(() => {});
    return run;
  };
  return Object.fromEntries(Object.entries(actions).map(([name, action]) => [name, wrap(action)])) as T;
}

export function createAccount(db: Db, server: Server, crypto: Crypto) {
  async function load(): Promise<{ email: string; session: Session; key: string }> {
    const { account_email: email, account_session: session, account_key: key } = await getSettings(db);
    if (!email || !session || !key) throw new SignedOutError();
    return { email, session: JSON.parse(session) as Session, key };
  }
  const keep = (session: Session) => saveSettings(db, { account_session: JSON.stringify(session) });

  async function forget(): Promise<void> {
    await db.execute("DELETE FROM settings WHERE key IN ('account_email', 'account_session', 'account_key', 'account_synced_at')");
    await forgetSync(db);
  }

  async function renew(session: Session): Promise<Session> {
    const next = await server.refresh(session);
    await keep(next);
    return next;
  }
  /** The saved session, renewed when it is about to run out. */
  async function current() {
    const saved = await load();
    return { ...saved, session: saved.session.expiresAt > Date.now() ? saved.session : await renew(saved.session) };
  }

  /**
   * Signs in anew, which also proves that the user knows the password.
   * `lockedFor` is the email the password was last set with, if that is another one.
   */
  async function enter(email: string, password: string, code: string, lockedFor = email): Promise<Session> {
    const session = await server.signIn(email, await crypto.login(lockedFor, password));
    if (!session.factorId) return session;
    try {
      if (!code.trim()) throw new NeedsCodeError();
      return await server.passTwoStep(session, session.factorId, code.trim());
    } catch (e) {
      await server.signOut(session, "local").catch(() => {});
      throw e;
    }
  }

  async function start(email: string, session: Session, key: string): Promise<void> {
    await forgetSync(db);
    await saveSettings(db, { account_email: email, account_session: JSON.stringify(session), account_key: key });
  }

  /** The server only ends a session that has not run out, so an old one is renewed first. */
  const end = async (session: Session) => server.signOut(session.expiresAt > Date.now() ? session : await server.refresh(session), "local");

  /** Keeps the new sign-in in place of the one this computer had. */
  async function replaceSession(session: Session): Promise<void> {
    const { session: old } = await load();
    await keep(session);
    await end(old).catch(() => {});
  }

  /** `kept` opens with the password that works until the new one is accepted. */
  async function setPassword(session: Session, email: string, password: string, key: string, kept: string): Promise<void> {
    const next = await crypto.passwordKeys(email, password, key);
    await server.changeKeys(session, { new_password_key: next.passwordKey, kept_password_key: kept });
    await server.allowChange(session, "password");
    await sendLogin(session, next.login);
    await server.clearOldKey(session);
  }
  async function sendLogin(session: Session, login: string): Promise<void> {
    try {
      await server.updateUser(session, { password: login });
    } catch (e) {
      // Already the same after a try that stopped halfway.
      if (!(e instanceof ServerError && e.code === "same_password")) throw e;
    }
  }

  /** Gives a new account its keys, and answers with its recovery code. */
  async function createKeys(session: Session, email: string, password: string): Promise<string> {
    const key = await crypto.newKey();
    const { passwordKey } = await crypto.passwordKeys(email, password, key);
    const recovery = await crypto.recovery(key);
    await server.createKeys(session, passwordKey, recovery.recoveryKey);
    await start(email, session, key);
    return recovery.code;
  }

  const account = {
    signUp: async (email: string, password: string) => {
      const problem = passwordProblem(password, email);
      if (problem) throw new Error(problem);
      await server.signUp(clean(email), await crypto.login(clean(email), password));
    },
    confirmEmail: async (email: string, code: string) => {
      const session = await server.verifyCode("signup", clean(email), code.trim());
      if (session) await server.signOut(session, "local").catch(() => {});
    },
    resendCode: (email: string) => server.sendSignUpCode(clean(email)),

    /** Answers with a recovery code the first time, when the account gets its keys. */
    signIn: async (address: string, password: string, code = ""): Promise<{ recoveryCode: string | null }> => {
      const email = clean(address);
      const session = await enter(email, password, code);
      const keys = await server.keys(session);
      if (!keys) return { recoveryCode: await createKeys(session, email, password) };
      const key = await crypto.open(email, password, [keys.password_key, ...(keys.old_password_key ? [keys.old_password_key] : [])]);
      if (keys.old_password_key) {
        // A password change stopped halfway. This password works, so make its key the only one.
        const { passwordKey } = await crypto.passwordKeys(email, password, key);
        await server.changeKeys(session, { new_password_key: passwordKey });
        await server.clearOldKey(session);
      }
      await start(email, session, key);
      return { recoveryCode: null };
    },

    providers: () => server.providers(),
    /** Proves who someone is through the browser. It cannot open the data, so `choosePassword` or `unlock` comes next. */
    signInWith: async (provider: Provider, browser: Browser): Promise<{ session: Session; email: string }> => {
      const { verifier, challenge } = await createPkce();
      const { query } = await browser(providerUrl(provider, challenge));
      const code = new URLSearchParams(query).get("code");
      if (!code) throw new Error("The sign-in was not completed. Try again.");
      const { session, email } = await server.exchange(code, verifier);
      return { session, email: clean(email) };
    },
    hasKeys: async (session: Session) => (await server.keys(session)) !== null,
    /** The first time: this password locks the data, and also works with the email from now on. */
    choosePassword: async (session: Session, email: string, password: string): Promise<string> => {
      const problem = passwordProblem(password, email);
      if (problem) throw new Error(problem);
      await sendLogin(session, await crypto.login(email, password));
      return createKeys(session, email, password);
    },
    /** On another computer: the password opens the data, without being sent. */
    unlock: async (session: Session, email: string, password: string): Promise<void> => {
      const keys = await server.keys(session);
      if (!keys) throw new SignedOutError();
      const { password_key: newest, old_password_key: old } = keys;
      if (old) {
        // A password change stopped halfway, and only the server knows which password it has. Make it this one.
        const [key, other] = await crypto.open(email, password, [newest]).then(
          (key) => [key, old],
          async () => [await crypto.open(email, password, [old]), newest],
        );
        await setPassword(session, email, password, key, other);
        await start(email, session, key);
      } else await start(email, session, await crypto.open(email, password, [newest]));
    },
    /** Ends a sign-in that was not finished, unless this computer already uses it. */
    abandon: async (session: Session): Promise<void> => {
      const { account_session: saved } = await getSettings(db);
      if (saved && (JSON.parse(saved) as Session).access === session.access) return;
      await end(session).catch(() => {});
    },

    /** False when the server could not be told, so the session lives on there. This computer forgets it either way. */
    signOut: async (removeData: boolean): Promise<boolean> => {
      const { session } = await load();
      const isEnded = await end(session).then(
        () => true,
        (e: unknown) => e instanceof SignedOutError,
      );
      await forget();
      if (removeData) await removeLocalData(db);
      return isEnded;
    },
    /** Also ends the sign-in on this computer. */
    signOutEverywhere: async () => {
      await server.signOut((await current()).session, "global");
      await forget();
    },

    sendReset: (email: string) => server.sendReset(clean(email)),
    /** The first half of a reset: proves the email. Works once per code. */
    checkReset: async (email: string, code: string): Promise<Session> => {
      const session = await server.verifyCode("recovery", clean(email), code.trim());
      if (!session) throw new Error("This code is wrong or too old.");
      return session;
    },
    /** The second half. A computer that is signed in needs no recovery code. */
    finishReset: async (address: string, session: Session, password: string, recoveryCode: string): Promise<void> => {
      const email = clean(address);
      const problem = passwordProblem(password, email);
      if (problem) throw new Error(problem);
      const keys = await server.keys(session);
      if (!keys) throw new Error("This account has no saved data yet. Sign up again to start.");
      const saved = await getSettings(db);
      const isHere = saved.account_email === email && saved.account_key;
      const key = isHere ? isHere : await crypto.recover(recoveryCode, keys.recovery_key);
      if (isHere) await keep(session);
      await setPassword(session, email, password, key, keys.password_key);
      if (!isHere) await start(email, session, key);
    },
    passTwoStep: (session: Session, code: string) => (session.factorId ? server.passTwoStep(session, session.factorId, code.trim()) : Promise.resolve(session)),
    /** For someone who has neither the password nor the recovery code. */
    eraseOnline: async (session: Session) => {
      await server.deleteAccount(session);
      await forget();
    },

    changePassword: async (password: string, next: string, code = "") => {
      const { email, key } = await load();
      const problem = passwordProblem(next, email);
      if (problem) throw new Error(problem);
      const session = await enter(email, password, code);
      const kept = await crypto.passwordKeys(email, password, key);
      await replaceSession(session);
      await setPassword(session, email, next, key, kept.passwordKey);
    },
    newRecoveryCode: async (password: string, code = ""): Promise<string> => {
      const { email, key } = await load();
      const session = await enter(email, password, code);
      const recovery = await crypto.recovery(key);
      await server.changeKeys(session, { new_recovery_key: recovery.recoveryKey });
      await replaceSession(session);
      return recovery.code;
    },
    sendEmailChange: async (password: string, next: string, code = "") => {
      const { email } = await load();
      const session = await enter(email, password, code);
      await replaceSession(session);
      await server.allowChange(session, "email");
      await server.updateUser(session, { email: clean(next) });
    },
    /** The email is part of what locks the data key, so the password is needed to lock it again. */
    finishEmailChange: async (password: string, address: string, oldCode: string, newCode: string, code = "") => {
      const next = clean(address);
      const { email, session, key } = await current();
      // A try that stopped halfway has used its codes already.
      if ((await server.user(session)).email !== next) {
        if (oldCode.trim()) await server.verifyCode("email_change", email, oldCode.trim());
        if (newCode.trim()) await server.verifyCode("email_change", next, newCode.trim());
        if ((await server.user(session)).email !== next) throw new Error("Type the code from both emails.");
      }
      const fresh = await enter(next, password, code, email).catch((e: unknown) => {
        if (e instanceof ServerError && e.code === "invalid_credentials") return enter(next, password, code);
        throw e;
      });
      const kept = await crypto.passwordKeys(email, password, key);
      await replaceSession(fresh);
      await setPassword(fresh, next, password, key, kept.passwordKey);
      await saveSettings(db, { account_email: next });
    },

    twoStep: async () => (await server.user((await current()).session)).factors?.some((f) => f.status === "verified") ?? false,
    startTwoStep: async (password: string) => {
      const { email } = await load();
      const session = await enter(email, password, "");
      await replaceSession(session);
      // One that was started and never finished would be in the way.
      for (const factor of (await server.user(session)).factors ?? []) if (factor.status !== "verified") await server.removeTwoStep(session, factor.id);
      await server.allowChange(session, "two-step");
      const { id, totp } = await server.startTwoStep(session);
      return { factorId: id, secret: totp.secret, picture: totp.qr_code };
    },
    finishTwoStep: async (factorId: string, code: string) => keep(await server.passTwoStep((await current()).session, factorId, code.trim())),
    stopTwoStep: async (password: string, code: string) => {
      const { email } = await load();
      const session = await enter(email, password, code);
      await replaceSession(session);
      for (const factor of (await server.user(session)).factors ?? []) {
        await server.allowChange(session, "two-step");
        await server.removeTwoStep(session, factor.id);
      }
    },

    devices: async () => server.devices((await current()).session),
    signOutDevice: async (id: string) => server.signOutDevice((await current()).session, id),
    deleteAccount: async (password: string, code = "") => {
      const { email } = await load();
      await server.deleteAccount(await enter(email, password, code));
      await forget();
    },

    /** Null when nobody is signed in. */
    sync: async (): Promise<SyncOutcome | null> => {
      if (!(await getSettings(db)).account_email) return null;
      try {
        const { key } = await load();
        const outcome = await syncData(
          db,
          {
            version: async () => {
              const { session } = await current();
              // Seeing nothing means it was signed out elsewhere, which renewing it will confirm.
              const version = (await server.version(session)) ?? (await server.version(await renew(session)));
              if (version === null) throw new SignedOutError();
              return version;
            },
            pull: async (after, limit) => server.pull((await current()).session, after, limit),
            push: async (changes) => server.push((await current()).session, changes),
          },
          crypto,
          key,
        );
        await saveSettings(db, { account_synced_at: new Date().toISOString() });
        return outcome;
      } catch (e) {
        if (e instanceof SignedOutError) await forget();
        throw e;
      }
    },
  };
  return oneAtATime(account);
}
export type Account = ReturnType<typeof createAccount>;
