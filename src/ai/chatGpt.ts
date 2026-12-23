import type { Db } from "../db/db";
import { getSettings, saveSettings, type SettingKey } from "../db/settings";
import { type Browser, createPkce, fromBase64Url, randomText, readCallback } from "./browserSignIn";
import type { Http, Prompt } from "./client";

/** Stands in for a server address in the settings: requests use the user's ChatGPT plan instead of a key. */
export const CHATGPT = "chatgpt";

const ISSUER = "https://auth.openai.com";
const TOKEN_URL = `${ISSUER}/api/accounts/oauth/token`;
const API = "https://api.openai.com/v1";
const PLAN_SCOPE = "chatgpt.tokens.use.direct";
const SCOPE = `openid profile email offline_access resource.invoke ${PLAN_SCOPE}`;
/** Used once per account. The callback then brings the client id to keep. */
const NEW_CLIENT = "dynamic_agent_client";

/** The account and client id are kept after signing out, because signing in again must reuse them. */
interface Session {
  clientId: string;
  subject: string;
  email: string;
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: number;
}
interface Tokens {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  id_token?: string;
  scope?: string;
}

const readSession = (settings: Partial<Record<SettingKey, string>>): Session | null =>
  settings.chatgpt_session ? JSON.parse(settings.chatgpt_session) : null;
const saveSession = (db: Db, session: Session) => saveSettings(db, { chatgpt_session: JSON.stringify(session) });
const withoutTokens = ({ clientId, subject, email }: Session): Session => ({ clientId, subject, email });
const withTokens = (session: Session, tokens: Tokens): Session => ({
  ...withoutTokens(session),
  accessToken: tokens.access_token,
  refreshToken: tokens.refresh_token,
  expiresAt: Date.now() + tokens.expires_in * 1000,
});

export function chatGptAccount(settings: Partial<Record<SettingKey, string>>): { email: string; signedIn: boolean } {
  const session = readSession(settings);
  return { email: session?.email ?? "", signedIn: !!session?.refreshToken };
}

const postForm = (http: Http, url: string, values: Record<string, string>) =>
  http(url, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(values).toString() }).catch(() => {
    throw new Error("Could not reach ChatGPT. Check your connection.");
  });

/** The status and OpenAI's short code, such as "400 invalid_grant". Other text is left out, in case it is private. */
async function errorCode(response: Response): Promise<string> {
  const { error } = (await response.json().catch(() => ({}))) as { error?: string | { code?: string } };
  const code = typeof error === "string" ? error : error?.code;
  return code && /^[\w.-]{1,60}$/.test(code) ? `${response.status} ${code}` : `${response.status}`;
}

/** Checks who signed in: OpenAI's signature, and that the token was made for this app and this sign-in. */
async function verifyIdToken(token: string, clientId: string, nonce: string, http: Http): Promise<{ sub: string; email?: string }> {
  try {
    const [head, body, signature] = token.split(".");
    const decode = (part: string) => JSON.parse(new TextDecoder().decode(fromBase64Url(part)));
    const { keys } = (await (await http(`${ISSUER}/.well-known/jwks.json`)).json()) as { keys: (JsonWebKey & { kid: string })[] };
    const jwk = keys.find((key) => key.kid === decode(head).kid);
    const algorithm = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
    const key = await crypto.subtle.importKey("jwk", jwk as JsonWebKey, algorithm, false, ["verify"]);
    const claims = decode(body);
    const isValid =
      (await crypto.subtle.verify(algorithm, key, fromBase64Url(signature), new TextEncoder().encode(`${head}.${body}`))) &&
      claims.iss === ISSUER &&
      [claims.aud].flat().includes(clientId) &&
      claims.exp * 1000 > Date.now() &&
      claims.nonce === nonce &&
      claims.sub;
    if (isValid) return claims;
  } catch {
    // Anything unreadable is not verified.
  }
  throw new Error("The ChatGPT sign-in could not be verified. Try again.");
}

/**
 * Signs in through the browser. Pass `another` to use a different account from last time.
 * `issued` is the client of a first sign-in that has to be repeated.
 */
export async function signInChatGpt(db: Db, http: Http, browser: Browser, another = false, issued?: string): Promise<void> {
  const settings = await getSettings(db);
  const saved = readSession(settings);
  // A client saved without an account is from a sign-in that never finished.
  const known = another || issued || !saved?.subject ? null : saved;
  const registered = issued ?? known?.clientId;
  const hostId = settings.chatgpt_host_id || `urn:uuid:${crypto.randomUUID()}`;
  if (!settings.chatgpt_host_id) await saveSettings(db, { chatgpt_host_id: hostId });

  const { verifier, challenge } = await createPkce();
  const [state, nonce] = [randomText(), randomText()];
  const redirect = "http://127.0.0.1:__PORT__/auth/callback";
  const { port, query } = await browser(
    `${ISSUER}/api/accounts/authorize?${new URLSearchParams({
      ...(registered ? { client_id: registered, ...(known && { login_hint: known.email }) } : { client_id: NEW_CLIENT, agent_name_hint: "Helpmi" }),
      ext_agent_host_id: hostId,
      response_type: "code",
      redirect_uri: redirect,
      scope: SCOPE,
      resource: API,
      state,
      nonce,
      code_challenge: challenge,
      code_challenge_method: "S256",
    })}`,
  );
  const callback = readCallback(query, state);
  const clientId = callback.clientId ?? registered;
  if (!clientId || clientId === NEW_CLIENT || (registered && clientId !== registered)) {
    throw new Error("The sign-in was not completed. Try again.");
  }

  const response = await postForm(http, TOKEN_URL, {
    grant_type: "authorization_code",
    client_id: clientId,
    code: callback.code,
    code_verifier: verifier,
    redirect_uri: redirect.replace("__PORT__", String(port)),
    resource: API,
  });
  if (!response.ok) {
    const reason = await errorCode(response);
    // OpenAI may refuse the code of a first sign-in. It then has to be repeated with the client it just issued.
    if (!registered && reason.endsWith(" invalid_grant")) return signInChatGpt(db, http, browser, another, clientId);
    throw new Error(`ChatGPT did not finish signing you in (${reason}). Try again.`);
  }
  const tokens = (await response.json()) as Tokens;
  const { sub, email = "" } = await verifyIdToken(tokens.id_token ?? "", clientId, nonce, http);
  if (known && sub !== known.subject) throw new Error(`That is not the account you used before. Choose “Use another account” to switch.`);

  const session = { clientId, subject: sub, email };
  if (!tokens.scope?.split(" ").includes(PLAN_SCOPE)) {
    await saveSession(db, session);
    throw new Error("You signed in but did not allow Helpmi to use your ChatGPT plan. Sign in again and allow it.");
  }
  await saveSession(db, withTokens(session, tokens));
}

export async function signOutChatGpt(db: Db, http: Http): Promise<void> {
  const session = readSession(await getSettings(db));
  if (!session) return;
  await saveSession(db, withoutTokens(session));
  if (!session.refreshToken) return;
  const values = { token: session.refreshToken, token_type_hint: "refresh_token", client_id: session.clientId };
  const response = await postForm(http, `${ISSUER}/api/accounts/oauth/revoke`, values).catch(() => undefined);
  if (!response?.ok) throw new Error("Signed out here, but ChatGPT could not be told. You can also disconnect Helpmi in ChatGPT's settings.");
}

const SIGN_IN_AGAIN = "Sign in to ChatGPT again in Settings.";
const DEAD_SESSION = /invalid_grant|invalid_refresh_token|token_expired|refresh_token_(expired|invalidated|reused)/;

async function refresh(db: Db, session: Session, http: Http): Promise<string> {
  const response = await postForm(http, TOKEN_URL, {
    grant_type: "refresh_token",
    client_id: session.clientId,
    refresh_token: session.refreshToken ?? "",
    resource: API,
  });
  if (response.ok) {
    const tokens = (await response.json()) as Tokens;
    await saveSession(db, withTokens(session, tokens));
    return tokens.access_token;
  }
  if (!DEAD_SESSION.test(await response.text())) throw new Error("ChatGPT is not available right now. Try again later.");
  await saveSession(db, withoutTokens(session));
  throw new Error(SIGN_IN_AGAIN);
}

// A refresh token works once, so requests made at the same time share one refresh.
let refreshing: Promise<string> | undefined;

/** A working access token, renewed first if it is about to run out. */
export function chatGptToken(db: Db, http: Http): Promise<string> {
  refreshing ??= (async () => {
    const session = readSession(await getSettings(db));
    if (!session?.accessToken || !session.refreshToken) throw new Error(SIGN_IN_AGAIN);
    if ((session.expiresAt ?? 0) > Date.now() + 5 * 60_000) return session.accessToken;
    return refresh(db, session, http);
  })().finally(() => {
    refreshing = undefined;
  });
  return refreshing;
}

function explainPlanError(code: string | undefined, status?: number): string {
  if (code === "subscription_sharing_usage_limit_exceeded") {
    return "You have reached your ChatGPT plan's limit, or the limit you set for Helpmi. Check chatgpt.com/settings/usage.";
  }
  if (code === "subscription_sharing_user_not_eligible") return "Your ChatGPT plan or workspace does not allow use in other apps. Choose another provider in Settings.";
  if (status === 401) return SIGN_IN_AGAIN;
  return `ChatGPT returned an error (${code ?? status ?? "unknown"}). Try again later.`;
}

const request = async (token: string, path: string, http: Http, body?: unknown): Promise<Response> => {
  const response = await http(`${API}${path}`, {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: body ? JSON.stringify(body) : undefined,
  }).catch(() => {
    throw new Error("Could not reach ChatGPT. Check your connection.");
  });
  if (response.ok) return response;
  const { error } = (await response.json().catch(() => ({}))) as { error?: { code?: string } };
  throw new Error(explainPlanError(error?.code, response.status));
};

/** The models this account can use, best first. */
export async function listPlanModels(token: string, http: Http): Promise<string[]> {
  const { models = [] } = (await (await request(token, "/models", http)).json()) as { models?: { slug: string; visibility: string }[] };
  return models.filter((model) => model.visibility === "list").map((model) => model.slug);
}

interface StreamEvent {
  type: string;
  delta?: string;
  response?: { error?: { code?: string } };
}

/** Plan requests must be streamed, and only count once `response.completed` arrives. */
export async function completeWithPlan(token: string, model: string, prompt: Prompt, http: Http): Promise<string> {
  const response = await request(token, "/responses", http, {
    model,
    instructions: prompt.system,
    input: [{ role: "user", content: prompt.text }],
    store: false,
    stream: true,
  });
  let answer = "";
  for (const line of (await response.text()).split(/\r?\n/)) {
    if (!line.startsWith("data: {")) continue;
    const event = JSON.parse(line.slice(6)) as StreamEvent;
    if (event.type === "response.output_text.delta") answer += event.delta ?? "";
    if (event.type === "response.failed") throw new Error(explainPlanError(event.response?.error?.code));
    if (event.type === "response.completed") {
      if (!answer) throw new Error("The AI's answer was empty. Try again.");
      return answer;
    }
  }
  throw new Error("The AI's answer was cut off. Try again.");
}
