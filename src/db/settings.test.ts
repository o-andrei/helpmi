// @vitest-environment node
import { expect, test, vi } from "vitest";
import { getSettings, saveSettings } from "./settings";
import { openTestDb } from "./testDb";

test("related settings are saved together, in one statement", async () => {
  const db = await openTestDb();
  await saveSettings(db, { ai_base_url: "https://a", ai_api_key: "k", name: "A" });
  const execute = vi.spyOn(db, "execute");
  await saveSettings(db, { ai_base_url: "https://b", ai_api_key: "" });
  expect(execute).toHaveBeenCalledTimes(1);
  expect(await getSettings(db)).toEqual({ ai_base_url: "https://b", ai_api_key: "", name: "A" });
});
