import type { Locked } from "./crypto";
import type { Remote } from "./engine";

const URL_BASE = "https://byciwvigiakzbxnphuzz.supabase.co";
/** Made to be public. What a user may reach is decided on the server, by who is signed in. */
const PUBLIC_KEY = "sb_publishable_gluFXH1khxTNmjyVp8szqQ_8u2uvmAI";

export type Http = (url: string, init?: RequestInit) => Promise<Response>;

export interface Session {
  access: string;
  refresh: string;
  /** Milliseconds. */
  expiresAt: number;
  /** The two-step login still to be passed, if any. */
  factorId: string | null;
}
/** Services that can prove who someone is, by the server's name for them. */
export const PROVIDERS = { google: "Google", github: "GitHub", azure: "Microsoft" } as const;
export type Provider = keyof typeof PROVIDERS;

interface Keys {
  password_key: string;
  recovery_key: string;
  old_password_key: string | null;
}
export interface Device {
  id: string;
  device: string | null;
  signed_in_at: string;
  last_seen_at: string;
  is_this: boolean;
}

/** The server no longer accepts this computer's sign-in. */
export class SignedOutError extends Error {
  constructor() {
    super("This computer was signed out. Sign in again to sync.");
  }
}
export class ServerError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

const SIGNED_OUT = ["refresh_token_not_found", "refresh_token_already_used", "session_not_found", "session_expired", "user_not_found", "user_banned"];

const MESSAGES: Record<string, string> = {
  invalid_credentials: "The email or password is not right.",
  email_not_confirmed: "Confirm your email first. Type the code we sent you.",
  email_address_invalid: "This email address does not work. Check it for typos.",
  email_address_not_authorized: "Helpmi cannot send email to this address yet.",
  over_email_send_rate_limit: "Too many emails were sent. Wait an hour and try again.",
  over_request_rate_limit: "Too many tries. Wait a few minutes and try again.",
  otp_expired: "This code is wrong or too old.",
  same_password: "Choose a password you are not using now.",
  email_exists: "This email already has an account.",
  mfa_verification_failed: "This authenticator code is not right.",
  mfa_challenge_expired: "This authenticator code is too old. Type the current one.",
  signup_disabled: "New accounts are closed at the moment.",
  "42501": "This took too long. Start again.",
  "23514": "Your online copy is full. Helpmi keeps up to 25 MB for each account.",
};

async function readError(response: Response): Promise<Error> {
  const body = (await response.json().catch(() => ({}))) as { error_code?: string; code?: string | number };
  const code = String(body.error_code ?? body.code ?? response.status);
  if (SIGNED_OUT.includes(code)) return new SignedOutError();
  const message = MESSAGES[code] ?? (response.status === 429 ? MESSAGES.over_request_rate_limit : `The sync server could not do this (${code}). Try again later.`);
  return new ServerError(code, message);
}

const deviceName = () => (/Windows/.test(navigator.userAgent) ? "Windows computer" : /Mac/.test(navigator.userAgent) ? "Mac" : "Computer");

interface Token {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  user?: { email?: string; factors?: { id: string; status: string }[] };
}
const toSession = (token: Token, isComplete = false): Session => ({
  access: token.access_token,
  refresh: token.refresh_token,
  // A minute early, so it cannot run out on the way.
  expiresAt: Date.now() + (token.expires_in - 60) * 1000,
  factorId: isComplete ? null : (token.user?.factors?.find((f) => f.status === "verified")?.id ?? null),
});

/** Where the browser starts. It comes back to this computer with a code that only works with the `challenge`'s secret. */
export const providerUrl = (provider: Provider, challenge: string) =>
  `${URL_BASE}/auth/v1/authorize?${new URLSearchParams({
    provider,
    redirect_to: "http://localhost:__PORT__/auth/callback",
    code_challenge: challenge,
    code_challenge_method: "s256",
    // Lets someone on a shared computer pick their own account.
    prompt: "select_account",
    ...(provider === "azure" && { scopes: "email" }),
  })}`;

/** Talks to the server. It keeps nothing. */
export function createServer(http: Http) {
  async function call<T>(method: string, path: string, session: Session | null, body?: unknown): Promise<T> {
    const response = await http(URL_BASE + path, {
      method,
      headers: {
        apikey: PUBLIC_KEY,
        "Content-Type": "application/json",
        "User-Agent": `Helpmi on ${deviceName()}`,
        ...(session && { Authorization: `Bearer ${session.access}` }),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    }).catch(() => {
      throw new Error("Helpmi could not reach the sync server. Check your internet connection.");
    });
    if (!response.ok) throw await readError(response);
    const text = await response.text();
    return (text ? JSON.parse(text) : null) as T;
  }
  const rpc = <T>(name: string, session: Session, body: unknown = {}) => call<T>("POST", `/rest/v1/rpc/${name}`, session, body);

  return {
    signUp: (email: string, login: string) => call<unknown>("POST", "/auth/v1/signup", null, { email, password: login }),
    signIn: async (email: string, login: string) => toSession(await call<Token>("POST", "/auth/v1/token?grant_type=password", null, { email, password: login })),
    /** The services that are set up on the server. */
    providers: async (): Promise<Provider[]> => {
      const { external } = await call<{ external: Record<string, boolean> }>("GET", "/auth/v1/settings", null);
      return (Object.keys(PROVIDERS) as Provider[]).filter((provider) => external[provider]);
    },
    /** Turns what the browser brought back into a sign-in. */
    exchange: async (code: string, verifier: string): Promise<{ session: Session; email: string }> => {
      const token = await call<Token>("POST", "/auth/v1/token?grant_type=pkce", null, { auth_code: code, code_verifier: verifier });
      const email = token.user?.email;
      if (!email) throw new Error("This account did not share an email address, which Helpmi needs. Use another way to sign in.");
      return { session: toSession(token), email };
    },
    refresh: async (session: Session) => toSession(await call<Token>("POST", "/auth/v1/token?grant_type=refresh_token", null, { refresh_token: session.refresh }), true),
    signOut: (session: Session, scope: "local" | "global" | "others") => call<unknown>("POST", `/auth/v1/logout?scope=${scope}`, session),
    sendReset: (email: string) => call<unknown>("POST", "/auth/v1/recover", null, { email }),
    /** Null when a second code is needed too, as for a new email address. */
    verifyCode: async (type: "signup" | "recovery" | "email_change", email: string, token: string) => {
      const answer = await call<Partial<Token>>("POST", "/auth/v1/verify", null, { type, email, token });
      return answer?.access_token ? toSession(answer as Token) : null;
    },
    sendSignUpCode: (email: string) => call<unknown>("POST", "/auth/v1/resend", null, { type: "signup", email }),
    user: (session: Session) => call<{ email: string; factors?: { id: string; status: string }[] }>("GET", "/auth/v1/user", session),
    updateUser: (session: Session, values: { password?: string; email?: string }) => call<unknown>("PUT", "/auth/v1/user", session, values),

    startTwoStep: (session: Session) =>
      call<{ id: string; totp: { qr_code: string; secret: string } }>("POST", "/auth/v1/factors", session, { factor_type: "totp", friendly_name: "Authenticator app", issuer: "Helpmi" }),
    passTwoStep: async (session: Session, factorId: string, code: string) => {
      const challenge = await call<{ id: string }>("POST", `/auth/v1/factors/${factorId}/challenge`, session, {});
      return toSession(await call<Token>("POST", `/auth/v1/factors/${factorId}/verify`, session, { challenge_id: challenge.id, code }), true);
    },
    removeTwoStep: (session: Session, factorId: string) => call<unknown>("DELETE", `/auth/v1/factors/${factorId}`, session),

    keys: async (session: Session): Promise<Keys | null> =>
      (await call<Keys[]>("GET", "/rest/v1/accounts?select=password_key,recovery_key,old_password_key", session))[0] ?? null,
    createKeys: (session: Session, password_key: string, recovery_key: string) => call<unknown>("POST", "/rest/v1/accounts", session, { password_key, recovery_key }),
    changeKeys: (session: Session, keys: { new_password_key?: string; kept_password_key?: string; new_recovery_key?: string }) => rpc<unknown>("change_keys", session, keys),
    /** Lets one such change through within a minute, and ends every other session. Needs a recent password or emailed code. */
    allowChange: (session: Session, action: "password" | "email" | "two-step") => rpc<unknown>("allow_change", session, { action }),
    clearOldKey: (session: Session) => rpc<unknown>("clear_old_key", session),
    deleteAccount: (session: Session) => rpc<unknown>("delete_account", session),
    devices: (session: Session) => rpc<Device[]>("list_devices", session),
    signOutDevice: (session: Session, device_id: string) => rpc<unknown>("sign_out_device", session, { device_id }),

    /** Null when this session may see nothing, because it was signed out elsewhere. */
    version: async (session: Session): Promise<number | null> => (await call<{ version: number }[]>("GET", "/rest/v1/accounts?select=version", session))[0]?.version ?? null,
    pull: (session: Session, after: number, limit: number) =>
      call<(Locked & { version: number })[]>("GET", `/rest/v1/items?select=id,data,version&version=gt.${after}&order=version&limit=${limit}`, session),
    push: (session: Session, changes: Parameters<Remote["push"]>[0]) => rpc<{ id: string; version: number }[]>("push_items", session, { changes }),
  };
}
export type Server = ReturnType<typeof createServer>;
