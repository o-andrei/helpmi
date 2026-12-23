import type { Crypto, Locked } from "./crypto";
import type { Remote } from "./engine";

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
