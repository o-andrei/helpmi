import type { Db } from "./db";

export type SettingKey = "name" | "theme" | "canvas_ics_url" | "last_synced_at" | "ai_api_key" | "ai_base_url" | "ai_model" | "chatgpt_session" | "chatgpt_host_id" | "old_secrets_cleared" | "account_email" | "account_session" | "account_key" | "account_synced_at" | "sync_cursor";

/** The Canvas link counts, because anyone who has it can read the calendar. */
const SECRETS: SettingKey[] = ["ai_api_key", "canvas_ics_url", "chatgpt_session", "account_session"];
const SEALED = "sealed:";
const isOpen = (key: SettingKey, value: string) => SECRETS.includes(key) && value !== "" && !value.startsWith(SEALED);

/** Undefined when it cannot be opened, such as after copying the database to another computer. */
async function open(db: Db, key: SettingKey, value: string): Promise<string | undefined> {
  if (!SECRETS.includes(key) || !value.startsWith(SEALED)) return value;
  return db.unseal(key, value.slice(SEALED.length)).catch(() => undefined);
}

export async function getSettings(db: Db): Promise<Partial<Record<SettingKey, string>>> {
  const rows = await db.select<{ key: SettingKey; value: string }>("SELECT key, value FROM settings");
  const values = await Promise.all(rows.map(async ({ key, value }) => [key, await open(db, key, value)] as const));
  return Object.fromEntries(values.filter(([, value]) => value !== undefined));
}

export async function getSetting(db: Db, key: SettingKey): Promise<string | null> {
  return (await getSettings(db))[key] ?? null;
}

/** Saves settings in one statement, so a provider's address and key can never get out of step. */
export async function saveSettings(db: Db, values: Partial<Record<SettingKey, string>>): Promise<void> {
  const entries = await Promise.all((Object.entries(values) as [SettingKey, string][]).map(async ([key, value]) => [key, isOpen(key, value) ? SEALED + (await db.seal(key, value)) : value]));
  await db.execute(
    `INSERT INTO settings (key, value) VALUES ${entries.map(() => "(?, ?)").join(", ")}
     ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
    entries.flat(),
  );
}

export function setSetting(db: Db, key: SettingKey, value: string): Promise<void> {
  return saveSettings(db, { [key]: value });
}

/** Older versions kept secrets as plain text. */
export async function sealOldSecrets(db: Db): Promise<void> {
  const rows = await db.select<{ key: SettingKey; value: string }>("SELECT key, value FROM settings");
  for (const { key, value } of rows.filter((row) => isOpen(row.key, row.value))) {
    // Only if it is still the same, so a key typed in the meantime is not undone.
    await db.execute("UPDATE settings SET value = ? WHERE key = ? AND value = ?", [SEALED + (await db.seal(key, value)), key, value]);
  }
  // Rewriting the file clears the old text from its unused space. Noted only once it worked, so it is tried until then.
  if (rows.some((row) => row.key === "old_secrets_cleared")) return;
  await db.execute("VACUUM");
  await saveSettings(db, { old_secrets_cleared: "yes" });
}
