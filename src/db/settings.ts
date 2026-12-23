import type { Db } from "./db";

export type SettingKey = "name" | "theme" | "canvas_ics_url" | "last_synced_at" | "ai_api_key" | "ai_base_url" | "ai_model" | "chatgpt_session" | "chatgpt_host_id";

export async function getSettings(db: Db): Promise<Partial<Record<SettingKey, string>>> {
  const rows = await db.select<{ key: SettingKey; value: string }>("SELECT key, value FROM settings");
  return Object.fromEntries(rows.map((row) => [row.key, row.value]));
}

export async function getSetting(db: Db, key: SettingKey): Promise<string | null> {
  return (await getSettings(db))[key] ?? null;
}

/** Saves settings in one statement, so a provider's address and key can never get out of step. */
export async function saveSettings(db: Db, values: Partial<Record<SettingKey, string>>): Promise<void> {
  const entries = Object.entries(values);
  await db.execute(
    `INSERT INTO settings (key, value) VALUES ${entries.map(() => "(?, ?)").join(", ")}
     ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
    entries.flat(),
  );
}

export function setSetting(db: Db, key: SettingKey, value: string): Promise<void> {
  return saveSettings(db, { [key]: value });
}
