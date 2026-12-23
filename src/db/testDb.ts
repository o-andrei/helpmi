import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import type { Db } from "./db";

const MIGRATIONS = "src-tauri/migrations";

/** An in-memory database with the same migrations the app runs. */
export async function openTestDb(): Promise<Db> {
  const database = new DatabaseSync(":memory:");
  for (const file of readdirSync(MIGRATIONS).sort()) {
    database.exec(readFileSync(`${MIGRATIONS}/${file}`, "utf8"));
  }
  return {
    // node:sqlite rows have a null prototype; copy them so equality checks work.
    select: async <T>(sql: string, args: unknown[] = []) =>
      database.prepare(sql).all(...(args as SQLInputValue[])).map((row) => ({ ...row }) as T),
    execute: async (sql, args = []) => {
      database.prepare(sql).run(...(args as SQLInputValue[]));
    },
    // Hides the text like the real one, without the computer's password store.
    seal: async (name, text) => btoa(encodeURIComponent(`${name} ${text}`)),
    unseal: async (name, sealed) => {
      const text = decodeURIComponent(atob(sealed));
      if (!text.startsWith(`${name} `)) throw new Error("damaged");
      return text.slice(name.length + 1);
    },
  };
}
