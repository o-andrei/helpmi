// @vitest-environment node
import { expect, test, vi } from "vitest";
import { getSettings, saveSettings, sealOldSecrets } from "./settings";
import { openTestDb } from "./testDb";

test("related settings are saved together, in one statement", async () => {
  const db = await openTestDb();
  await saveSettings(db, { ai_base_url: "https://a", ai_api_key: "k", name: "A" });
  const execute = vi.spyOn(db, "execute");
  await saveSettings(db, { ai_base_url: "https://b", ai_api_key: "" });
  expect(execute).toHaveBeenCalledTimes(1);
  expect(await getSettings(db)).toEqual({ ai_base_url: "https://b", ai_api_key: "", name: "A" });
});

const stored = async (db: Awaited<ReturnType<typeof openTestDb>>) => JSON.stringify(await db.select("SELECT * FROM settings"));

test("secrets are encrypted in the database and read back as they were", async () => {
  const db = await openTestDb();
  const values = { ai_api_key: "sk-1", canvas_ics_url: "https://c/user_1.ics", chatgpt_session: '{"rt":"r"}', name: "A" };
  await saveSettings(db, values);
  for (const secret of ["sk-1", "user_1", "rt"]) expect(await stored(db)).not.toContain(secret);
  expect(await getSettings(db)).toEqual(values);
});
test("secrets from an older version are encrypted once", async () => {
  const db = await openTestDb();
  await db.execute("INSERT INTO settings (key, value) VALUES ('ai_api_key', 'sk-old'), ('ai_model', 'm'), ('canvas_ics_url', '')");
  await sealOldSecrets(db);
  const once = await stored(db);
  expect(once).not.toContain("sk-old");
  await sealOldSecrets(db);
  expect(await stored(db)).toBe(once);
  expect(await getSettings(db)).toEqual({ ai_api_key: "sk-old", ai_model: "m", canvas_ics_url: "" });
});
test("a secret that cannot be opened counts as missing, and is kept", async () => {
  const db = await openTestDb();
  await saveSettings(db, { ai_api_key: "sk-1", name: "A" });
  const other = { ...db, unseal: () => Promise.reject(new Error("locked")) };
  expect(await getSettings(other)).toEqual({ name: "A" });
  expect(await getSettings(db)).toMatchObject({ ai_api_key: "sk-1" });
});
test("a secret is never saved as plain text when it cannot be encrypted", async () => {
  const db = await openTestDb();
  await expect(saveSettings({ ...db, seal: () => Promise.reject(new Error("locked")) }, { ai_api_key: "sk-1" })).rejects.toThrow("locked");
  expect(await getSettings(db)).toEqual({});
});
