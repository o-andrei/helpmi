// @vitest-environment node
import { createHash } from "node:crypto";
import { expect, test, vi } from "vitest";
import { connectOpenRouter } from "./openRouter";

test("signs in with PKCE and returns the key", async () => {
  let opened = new URL("https://x");
  const http = vi.fn(async (_url: string, _init?: RequestInit) => Response.json({ key: "sk-or-1" }));
  const key = await connectOpenRouter(http, async (url) => {
    opened = new URL(url);
    return { port: 5000, query: `code=c1&state=${opened.searchParams.get("state")}` };
  });
  expect(key).toBe("sk-or-1");
  expect(opened.origin + opened.pathname).toBe("https://openrouter.ai/auth");
  expect(opened.searchParams.get("callback_url")).toBe("http://localhost:__PORT__/auth/callback");
  const [url, init] = http.mock.calls[0];
  expect(url).toBe("https://openrouter.ai/api/v1/auth/keys");
  const sent = JSON.parse(init?.body as string);
  expect(sent).toMatchObject({ code: "c1", code_challenge_method: "S256" });
  expect(createHash("sha256").update(sent.code_verifier).digest("base64url")).toBe(opened.searchParams.get("code_challenge"));
});
test.each(["code=c1&state=wrong", "code=c1", "error=access_denied"])("refuses the callback %s", async (query) => {
  const http = vi.fn();
  await expect(connectOpenRouter(http, async () => ({ port: 1, query }))).rejects.toThrow("not completed");
  expect(http).not.toHaveBeenCalled();
});
test("a refused code is explained", async () => {
  const browser = async (url: string) => ({ port: 1, query: `code=c&state=${new URL(url).searchParams.get("state")}` });
  await expect(connectOpenRouter(async () => new Response("", { status: 403 }), browser)).rejects.toThrow("Try again");
});
