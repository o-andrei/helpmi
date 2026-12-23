import { invoke } from "@tauri-apps/api/core";
import Database from "@tauri-apps/plugin-sql";

/** Calls may run on different pooled connections, so each write must be one statement. */
export interface Db {
  select<T>(sql: string, args?: unknown[]): Promise<T[]>;
  execute(sql: string, args?: unknown[]): Promise<void>;
  /** Encrypts a secret so only this computer can read it. `name` must be the same to unseal it. */
  seal(name: string, text: string): Promise<string>;
  unseal(name: string, sealed: string): Promise<string>;
}

export async function openDb(): Promise<Db> {
  const database = await Database.load("sqlite:helpmi.db");
  return {
    select: (sql, args) => database.select(sql, args),
    execute: async (sql, args) => {
      await database.execute(sql, args);
    },
    seal: (name, text) => invoke("seal", { name, text }),
    unseal: (name, sealed) => invoke("unseal", { name, sealed }),
  };
}
