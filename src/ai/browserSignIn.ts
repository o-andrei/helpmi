import { invoke } from "@tauri-apps/api/core";

/** Opens an address in the user's browser and resolves when it returns. `__PORT__` becomes the listener's port. */
export type Browser = (url: string) => Promise<{ port: number; query: string }>;

export const openBrowser: Browser = (url) => invoke("browser_sign_in", { url });
export const cancelSignIn = () => invoke<void>("cancel_sign_in");

const toBase64Url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export const fromBase64Url = (text: string) => Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

export const randomText = () => toBase64Url(crypto.getRandomValues(new Uint8Array(32)));

/** PKCE: only the app that knows the verifier can use the code the browser brings back. */
export async function createPkce(): Promise<{ verifier: string; challenge: string }> {
  const verifier = randomText();
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return { verifier, challenge: toBase64Url(new Uint8Array(hash)) };
}

/** The callback's values, if it answers this sign-in and was approved. */
export function readCallback(query: string, state: string): { code: string; clientId: string | null } {
  const values = new URLSearchParams(query);
  const code = values.get("code");
  if (!code || values.get("state") !== state) throw new Error("The sign-in was not completed. Try again.");
  return { code, clientId: values.get("client_id") };
}
