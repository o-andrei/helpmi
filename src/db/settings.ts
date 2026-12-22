import type { Db } from "./db";

export type SettingKey = "name" | "theme" | "canvas_ics_url" | "last_synced_at" | "ai_api_key" | "ai_base_url" | "ai_model";

/** Kept on this computer: never exported or logged. */
export const SECRET_SETTINGS: SettingKey[] = ["ai_api_key", "canvas_ics_url"];

export async function getSettings(db: Db): Promise<Partial<Record<SettingKey, string>>> {
  const rows = await db.select<{ key: SettingKey; value: string }>("SELECT key, value FROM settings");
  return Object.fromEntries(rows.map((row) => [row.key, row.value]));
}

export async function getSetting(db: Db, key: SettingKey): Promise<string | null> {
  return (await getSettings(db))[key] ?? null;
}

export async function setSetting(db: Db, key: SettingKey, value: string): Promise<void> {
  await db.execute("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value", [
    key,
    value,
  ]);
}
