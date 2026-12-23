import { invoke } from "@tauri-apps/api/core";

export interface Locked {
  id: string;
  data: string;
}

/** Runs on the native side. `key` is the account's data key, sealed so only this computer can use it. */
export interface Crypto {
  /** What the server knows as the password. The real one never leaves this computer. */
  login(email: string, password: string): Promise<string>;
  newKey(): Promise<string>;
  /** `locked` may hold two keys, because a password change can stop halfway. */
  open(email: string, password: string, locked: string[]): Promise<string>;
  recover(code: string, recoveryKey: string): Promise<string>;
  passwordKeys(email: string, password: string, key: string): Promise<{ login: string; passwordKey: string }>;
  recovery(key: string): Promise<{ code: string; recoveryKey: string }>;
  lockItems(key: string, items: { name: string; text: string }[]): Promise<Locked[]>;
  /** Null for each item that is damaged or was locked with another key. */
  openItems(key: string, items: Locked[]): Promise<(string | null)[]>;
}

export const nativeCrypto: Crypto = {
  login: (email, password) => invoke("account_login", { email, password }),
  newKey: () => invoke("account_new_key"),
  open: (email, password, locked) => invoke("account_open", { email, password, locked }),
  recover: (code, recoveryKey) => invoke("account_recover", { code, recoveryKey }),
  passwordKeys: (email, password, key) => invoke("account_password_keys", { email, password, key }),
  recovery: (key) => invoke("account_recovery", { key }),
  lockItems: (key, items) => invoke("lock_items", { key, items }),
  openItems: (key, items) => invoke("open_items", { key, items }),
};
