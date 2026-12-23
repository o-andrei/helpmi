// @vitest-environment node
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { beforeEach, expect, test, vi } from "vitest";
import type { Db } from "../db/db";
import { getSettings, saveSettings } from "../db/settings";
import { openTestDb } from "../db/testDb";
import { chatGptAccount, chatGptToken, completeWithPlan, signInChatGpt, signOutChatGpt } from "./chatGpt";

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
const idToken = (claims: object, key = privateKey) => {
  const body = `${encode({ alg: "RS256", kid: "k1" })}.${encode({ iss: "https://auth.openai.com", aud: "oaiapp_1", sub: "u1", email: "student@example.com", exp: Date.now() / 1000 + 3600, ...claims })}`;
  return `${body}.${sign("sha256", Buffer.from(body), key).toString("base64url")}`;
};
const SCOPE = "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct";

let db: Db;
let opened: URL;
let claims: object;
let reply: object;
let tokenRequests: URLSearchParams[];
const http = vi.fn(async (url: string, init?: RequestInit): Promise<Response> => {
  if (url.endsWith("jwks.json")) return Response.json({ keys: [{ ...publicKey.export({ format: "jwk" }), kid: "k1" }] });
  if (url.endsWith("/revoke")) return new Response("");
  tokenRequests.push(new URLSearchParams(init?.body as string));
  const nonce = opened?.searchParams.get("nonce");
  return Response.json({ access_token: "at-1", refresh_token: "rt-1", expires_in: 3600, scope: SCOPE, id_token: idToken({ nonce, ...claims }), ...reply });
});
const browser = (extra = "&client_id=oaiapp_1") => async (url: string) => {
  opened = new URL(url);
  return { port: 5000, query: `code=c1&state=${opened.searchParams.get("state")}${extra}` };
};

beforeEach(async () => {
  db = await openTestDb();
  [claims, reply, tokenRequests] = [{}, {}, []];
  http.mockClear();
});

test("a first sign-in registers this app and keeps the issued client", async () => {
  await signInChatGpt(db, http, browser());
  const asked = Object.fromEntries(opened.searchParams);
  expect(asked).toMatchObject({
    client_id: "dynamic_agent_client",
    agent_name_hint: "Helpmi",
    redirect_uri: "http://127.0.0.1:__PORT__/auth/callback",
    resource: "https://api.openai.com/v1",
    scope: SCOPE,
  });
  expect(asked.ext_agent_host_id).toMatch(/^urn:uuid:[0-9a-f-]{36}$/);
  const sent = Object.fromEntries(tokenRequests[0]);
  expect(sent).toMatchObject({ grant_type: "authorization_code", client_id: "oaiapp_1", code: "c1", redirect_uri: "http://127.0.0.1:5000/auth/callback" });
  expect(createHash("sha256").update(sent.code_verifier).digest("base64url")).toBe(asked.code_challenge);
  expect(chatGptAccount(await getSettings(db))).toEqual({ email: "student@example.com", signedIn: true });
  expect(await chatGptToken(db, http)).toBe("at-1");
});

test("signing in again reuses the client and host, and another account registers anew", async () => {
  await signInChatGpt(db, http, browser());
  const host = opened.searchParams.get("ext_agent_host_id");
  await signOutChatGpt(db, http);
  expect(chatGptAccount(await getSettings(db))).toEqual({ email: "student@example.com", signedIn: false });
  expect(JSON.stringify(await getSettings(db))).not.toMatch(/at-1|rt-1/);

  await signInChatGpt(db, http, browser(""));
  expect(opened.searchParams.get("client_id")).toBe("oaiapp_1");
  expect(opened.searchParams.get("login_hint")).toBe("student@example.com");
  expect(opened.searchParams.has("agent_name_hint")).toBe(false);
  expect(opened.searchParams.get("ext_agent_host_id")).toBe(host);

  await signInChatGpt(db, http, browser(), true);
  expect(opened.searchParams.get("client_id")).toBe("dynamic_agent_client");
});

test.each([
  ["a wrong nonce", { nonce: "other" }],
  ["another audience", { aud: "someone-else" }],
  ["another issuer", { iss: "https://evil.example" }],
  ["an expired token", { exp: 1 }],
])("rejects %s", async (_name, bad) => {
  claims = bad;
  await expect(signInChatGpt(db, http, browser())).rejects.toThrow("could not be verified");
  expect(chatGptAccount(await getSettings(db)).signedIn).toBe(false);
});
test("rejects a token signed by someone else", async () => {
  const other = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey;
  await expect(
    signInChatGpt(db, async (url, init) => {
      const response = await http(url, init);
      return url.endsWith("/token") ? Response.json({ ...(await response.json()), id_token: idToken({ nonce: opened.searchParams.get("nonce") }, other) }) : response;
    }, browser()),
  ).rejects.toThrow("could not be verified");
});
test("rejects a forged state, and a first sign-in without an issued client", async () => {
  await expect(signInChatGpt(db, http, async () => ({ port: 1, query: "code=c&state=x&client_id=oaiapp_1" }))).rejects.toThrow("not completed");
  await expect(signInChatGpt(db, http, browser(""))).rejects.toThrow("not completed");
  expect(tokenRequests).toEqual([]);
});
test("signing in without allowing plan use says so and saves no tokens", async () => {
  reply = { scope: "openid email" };
  await expect(signInChatGpt(db, http, browser())).rejects.toThrow("did not allow");
  expect(chatGptAccount(await getSettings(db))).toEqual({ email: "student@example.com", signedIn: false });
});

const expire = async () => {
  const saved = JSON.parse((await getSettings(db)).chatgpt_session as string);
  await saveSettings(db, { chatgpt_session: JSON.stringify({ ...saved, expiresAt: Date.now() + 1000 }) });
};
test("an old token is refreshed once, even when two requests need it", async () => {
  await signInChatGpt(db, http, browser());
  await expire();
  reply = { access_token: "at-2", refresh_token: "rt-2" };
  expect(await Promise.all([chatGptToken(db, http), chatGptToken(db, http)])).toEqual(["at-2", "at-2"]);
  expect(tokenRequests).toHaveLength(2);
  expect(Object.fromEntries(tokenRequests[1])).toEqual({ grant_type: "refresh_token", client_id: "oaiapp_1", refresh_token: "rt-1", resource: "https://api.openai.com/v1" });
  expect((await getSettings(db)).chatgpt_session).toContain("rt-2");
});
test("a dead session asks for a new sign-in, but an outage keeps it", async () => {
  await signInChatGpt(db, http, browser());
  await expire();
  await expect(chatGptToken(db, async () => new Response("", { status: 503 }))).rejects.toThrow("Try again");
  expect(chatGptAccount(await getSettings(db)).signedIn).toBe(true);
  await expect(chatGptToken(db, async () => Response.json({ error: "invalid_grant" }, { status: 400 }))).rejects.toThrow("Sign in to ChatGPT again");
  expect(chatGptAccount(await getSettings(db)).signedIn).toBe(false);
  await expect(chatGptToken(db, http)).rejects.toThrow("Sign in to ChatGPT");
});

const stream = (...events: object[]) => new Response(events.map((e) => `event: x\ndata: ${JSON.stringify(e)}\n\n`).join(""));
const ask = (response: Response, spy = vi.fn(async (_url: string, _init?: RequestInit) => response)) => ({ spy, answer: completeWithPlan("at-1", "gpt-x", { system: "s", text: "t" }, spy) });
test("reads a streamed answer", async () => {
  const { spy, answer } = ask(stream({ type: "response.output_text.delta", delta: "hel" }, { type: "response.output_text.delta", delta: "lo" }, { type: "response.completed" }));
  expect(await answer).toBe("hello");
  const [url, init] = spy.mock.calls[0];
  expect(url).toBe("https://api.openai.com/v1/responses");
  expect(JSON.parse(init?.body as string)).toEqual({ model: "gpt-x", instructions: "s", input: [{ role: "user", content: "t" }], store: false, stream: true });
});
test("an answer that stops early is an error", async () => {
  await expect(ask(stream({ type: "response.output_text.delta", delta: "hel" })).answer).rejects.toThrow("cut off");
});
test.each([
  [stream({ type: "response.failed", response: { error: { code: "subscription_sharing_usage_limit_exceeded" } } }), "limit"],
  [Response.json({ error: { code: "subscription_sharing_usage_limit_exceeded" } }, { status: 429 }), "limit"],
  [Response.json({ error: { code: "subscription_sharing_user_not_eligible" } }, { status: 403 }), "plan"],
  [Response.json({ detail: "no" }, { status: 503 }), "503"],
])("plan errors are explained (%#)", async (response, message) => {
  await expect(ask(response).answer).rejects.toThrow(message);
});

const refuse = (body: string, status = 400) => async (url: string, init?: RequestInit) =>
  url.endsWith("/token") ? new Response(body, { status }) : http(url, init);
test("a refused first code sends the user back once with the issued client", async () => {
  let refusals = 0;
  const once = (url: string, init?: RequestInit) => (url.endsWith("/token") && !refusals++ ? refuse('{"error": "invalid_grant"}')(url, init) : http(url, init));
  const asked: string[] = [];
  await signInChatGpt(db, once, async (url) => {
    asked.push(new URL(url).searchParams.get("client_id") ?? "");
    return browser(asked.length === 1 ? undefined : "")(url);
  });
  expect(asked).toEqual(["dynamic_agent_client", "oaiapp_1"]);
  expect(opened.searchParams.has("login_hint")).toBe(false);
  expect(opened.searchParams.has("agent_name_hint")).toBe(false);
  expect(chatGptAccount(await getSettings(db))).toEqual({ email: "student@example.com", signedIn: true });
});
test("a second refusal says why, and the next sign-in starts over", async () => {
  const opens = vi.fn(browser());
  await expect(signInChatGpt(db, refuse('{"error": "invalid_grant"}'), opens)).rejects.toThrow("(400 invalid_grant)");
  expect(opens).toHaveBeenCalledTimes(2);
  await signInChatGpt(db, http, browser());
  expect(opened.searchParams.get("client_id")).toBe("dynamic_agent_client");
});
test("reads a nested error code, and never shows other text the server sent", async () => {
  await expect(signInChatGpt(db, refuse('{"error": {"code": "region_blocked", "message": "secret-text"}}', 403), browser())).rejects.toThrow("(403 region_blocked)");
  const error = await signInChatGpt(db, refuse("<html>secret-text", 502), browser()).catch((e: Error) => e.message);
  expect(error).toContain("(502)");
  expect(error).not.toContain("secret-text");
});
