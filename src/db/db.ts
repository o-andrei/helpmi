import Database from "@tauri-apps/plugin-sql";

/** Calls may run on different pooled connections, so each write must be one statement. */
export interface Db {
  select<T>(sql: string, args?: unknown[]): Promise<T[]>;
  execute(sql: string, args?: unknown[]): Promise<void>;
}

export async function openDb(): Promise<Db> {
  const database = await Database.load("sqlite:helpmi.db");
  return {
    select: (sql, args) => database.select(sql, args),
    execute: async (sql, args) => {
      await database.execute(sql, args);
    },
  };
}
