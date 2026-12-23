import type { Crypto, Locked } from "./crypto";
import type { Remote } from "./engine";
import { type Server, ServerError, type Session, SignedOutError } from "./server";

const hide = (text: string) => btoa(encodeURIComponent(text));
const show = (text: string) => decodeURIComponent(atob(text));

/** For tests. Follows the same rules as the real one, without protecting anything. */
export const fakeCrypto: Crypto = {
  login: async (email, password) => `login ${email} ${password}`,
  newKey: async () => `key${Math.random()}`,
  open: async (email, password, locked) => {
    const start = `${email} ${password} `;
    const found = locked.map(show).find((text) => text.startsWith(start));
    if (!found) throw new Error("This password does not open your data. Use your recovery code.");
    return found.slice(start.length);
  },
  recover: async (code, recoveryKey) => {
    const text = show(recoveryKey);
    if (!text.startsWith(`${code} `)) throw new Error("This recovery code is not the one for this account.");
    return text.slice(code.length + 1);
  },
  passwordKeys: async (email, password, key) => ({ login: `login ${email} ${password}`, passwordKey: hide(`${email} ${password} ${key}`) }),
  recovery: async (key) => {
    const code = `CODE-${Math.random().toString(36).slice(2, 8)}`;
    return { code, recoveryKey: hide(`${code} ${key}`) };
  },
  lockItems: async (key, items) => items.map(({ name, text }) => ({ id: hide(`id ${name}`), data: hide(`${key} ${text}`) })),
  openItems: async (key, items) =>
    items.map(({ data }) => {
      try {
        const text = show(data);
        return text.startsWith(`${key} `) ? text.slice(key.length + 1) : null;
      } catch {
        return null;
      }
    }),
};

/** Keeps items in memory with the same rules as the server's push_items. */
export function fakeRemote() {
  const items = new Map<string, Locked & { version: number }>();
  let version = 0;
  const calls = { pull: 0, push: 0 };
  const remote: Remote = {
    version: async () => version,
    pull: async (after, limit) => {
      calls.pull++;
      return [...items.values()].filter((i) => i.version > after).sort((a, b) => a.version - b.version).slice(0, limit);
    },
    push: async (changes) => {
      calls.push++;
      return changes.flatMap(({ id, data, base }) => {
        if ((items.get(id)?.version ?? 0) !== base) return [];
        items.set(id, { id, data, version: ++version });
        return [{ id, version }];
      });
    },
  };
  return { remote, items, calls };
}

interface FakeUser {
  email: string;
  password: string;
  isConfirmed: boolean;
  keys: { password_key: string; recovery_key: string; old_password_key: string | null } | null;
  online: ReturnType<typeof fakeRemote>;
  factor: { id: string; status: string } | null;
  nextEmail: string | null;
  allowed: string | null;
}

/** Keeps accounts in memory with the same rules as the real server. Every emailed or authenticator code is 123456. */
export function fakeServer() {
  const users = new Map<string, FakeUser>();
  const sessions = new Map<string, { user: FakeUser; isComplete: boolean; device: string }>();
  let count = 0;
  const fail = (code: string) => new ServerError(code, code);
  const open = (user: FakeUser, isComplete = !user.factor || user.factor.status !== "verified"): Session => {
    const id = `s${++count}`;
    sessions.set(id, { user, isComplete, device: `Device ${id}` });
    return { access: id, refresh: id, expiresAt: Date.now() + 3_600_000, factorId: isComplete ? null : (user.factor?.id ?? null) };
  };
  const find = ({ access }: Session) => {
    const session = sessions.get(access);
    if (!session) throw new SignedOutError();
    return session;
  };
  const complete = (session: Session) => {
    const found = find(session);
    if (!found.isComplete) throw fail("insufficient_aal");
    return found.user;
  };
  const byEmail = (email: string) => [...users.values()].find((u) => u.email === email);
  const usePermit = (user: FakeUser, action: string) => {
    if (user.keys && user.allowed !== action) throw fail("42501");
    user.allowed = null;
  };
  const checkCode = (code: string) => {
    if (code !== "123456") throw new ServerError("otp_expired", "This code is wrong or too old.");
  };
  const server: Server = {
    signUp: async (email, password) => {
      if (!byEmail(email)) users.set(email, { email, password, isConfirmed: false, keys: null, online: fakeRemote(), factor: null, nextEmail: null, allowed: null });
      return null;
    },
    signIn: async (email, password) => {
      const user = byEmail(email);
      if (user?.password !== password) throw new ServerError("invalid_credentials", "The email or password is not right.");
      if (!user.isConfirmed) throw new ServerError("email_not_confirmed", "Confirm your email first. Type the code we sent you.");
      return open(user);
    },
    providers: async () => ["google", "github"],
    // The code is the email.
    exchange: async (email) => {
      const user = byEmail(email) ?? { email, password: "none", isConfirmed: true, keys: null, online: fakeRemote(), factor: null, nextEmail: null, allowed: null };
      users.set(email, user);
      return { session: open(user), email };
    },
    refresh: async (session) => (find(session), { ...session, expiresAt: Date.now() + 3_600_000 }),
    signOut: async (session, scope) => {
      if (session.expiresAt <= Date.now()) throw fail("bad_jwt");
      const { user } = find(session);
      for (const [id, s] of sessions) if (s.user === user && (scope === "global" || (id === session.access) === (scope === "local"))) sessions.delete(id);
      return null;
    },
    sendReset: async () => null,
    sendSignUpCode: async () => null,
    verifyCode: async (type, email, code) => {
      checkCode(code);
      const user = [...users.values()].find((u) => u.email === email || u.nextEmail === email);
      if (!user) throw new ServerError("otp_expired", "This code is wrong or too old.");
      if (type === "signup") user.isConfirmed = true;
      if (type === "email_change" && user.nextEmail === email) user.email = email;
      return open(user);
    },
    user: async (session) => {
      const { user } = find(session);
      return { email: user.email, factors: user.factor ? [user.factor] : [] };
    },
    updateUser: async (session, values) => {
      const user = complete(session);
      usePermit(user, values.password ? "password" : "email");
      if (values.email) user.nextEmail = values.email;
      if (values.password) {
        user.password = values.password;
        for (const [id, s] of sessions) if (s.user === user && id !== session.access) sessions.delete(id);
      }
      return null;
    },
    startTwoStep: async (session) => {
      const user = complete(session);
      usePermit(user, "two-step");
      user.factor = { id: "f1", status: "unverified" };
      return { id: "f1", totp: { qr_code: "<svg xmlns='http://www.w3.org/2000/svg'/>", secret: "SECRET" } };
    },
    passTwoStep: async (session, _factorId, code) => {
      const { user } = find(session);
      if (code !== "123456") throw new ServerError("mfa_verification_failed", "This authenticator code is not right.");
      if (user.factor) user.factor.status = "verified";
      sessions.delete(session.access);
      return open(user, true);
    },
    removeTwoStep: async (session) => {
      const user = complete(session);
      if (user.factor?.status === "verified") usePermit(user, "two-step");
      user.factor = null;
      return null;
    },
    keys: async (session) => complete(session).keys,
    createKeys: async (session, password_key, recovery_key) => {
      complete(session).keys = { password_key, recovery_key, old_password_key: null };
      return null;
    },
    changeKeys: async (session, keys) => {
      const user = complete(session);
      if (user.keys)
        user.keys = {
          password_key: keys.new_password_key ?? user.keys.password_key,
          recovery_key: keys.new_recovery_key ?? user.keys.recovery_key,
          old_password_key: keys.kept_password_key ?? user.keys.old_password_key,
        };
      return null;
    },
    allowChange: async (session, action) => {
      const user = complete(session);
      user.allowed = action;
      for (const [id, s] of sessions) if (s.user === user && id !== session.access) sessions.delete(id);
      return null;
    },
    clearOldKey: async (session) => {
      const user = complete(session);
      if (user.keys) user.keys.old_password_key = null;
      return null;
    },
    deleteAccount: async (session) => {
      const user = complete(session);
      for (const [key, u] of users) if (u === user) users.delete(key);
      for (const [id, s] of sessions) if (s.user === user) sessions.delete(id);
      return null;
    },
    devices: async (session) => {
      const user = complete(session);
      const now = new Date().toISOString();
      return [...sessions].filter(([, s]) => s.user === user).map(([id, s]) => ({ id, device: s.device, signed_in_at: now, last_seen_at: now, is_this: id === session.access }));
    },
    signOutDevice: async (session, id) => (complete(session), sessions.delete(id), null),
    version: async (session) => {
      const found = sessions.get(session.access);
      return found?.isComplete && found.user.keys ? found.user.online.remote.version() : null;
    },
    pull: async (session, after, limit) => complete(session).online.remote.pull(after, limit),
    push: async (session, changes) => complete(session).online.remote.push(changes),
  };
  return { server, users, sessions };
}
