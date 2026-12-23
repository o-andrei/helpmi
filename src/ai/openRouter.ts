import { type Browser, createPkce, randomText, readCallback } from "./browserSignIn";
import type { Http } from "./client";

export const OPENROUTER = "https://openrouter.ai/api/v1";
/** Picks a free model for each request, so a new account works without paying. */
export const OPENROUTER_FREE_MODEL = "openrouter/free";

/** Signs in to OpenRouter in the browser and returns a key that belongs to the user's account. */
export async function connectOpenRouter(http: Http, browser: Browser): Promise<string> {
  const { verifier, challenge } = await createPkce();
  const state = randomText();
  const { query } = await browser(
    `https://openrouter.ai/auth?${new URLSearchParams({
      callback_url: "http://localhost:__PORT__/auth/callback",
      code_challenge: challenge,
      code_challenge_method: "S256",
      key_label: "Helpmi",
      state,
    })}`,
  );
  const { code } = readCallback(query, state);
  const response = await http(`${OPENROUTER}/auth/keys`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: "S256" }),
  }).catch(() => undefined);
  const { key } = (response?.ok ? await response.json() : {}) as { key?: string };
  if (!key) throw new Error("OpenRouter did not finish connecting. Try again.");
  return key;
}
