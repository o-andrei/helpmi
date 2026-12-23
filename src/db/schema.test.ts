// @vitest-environment node
import { expect, test } from "vitest";
import { openTestDb } from "./testDb";

const insert = (cols: string, values: string) =>
  `INSERT INTO assignments (id, title, updated_at, ${cols}) VALUES (lower(hex(randomblob(8))), 'HW', '2026-01-01T00:00:00Z', ${values})`;

test("creates every table", async () => {
  const db = await openTestDb();
  const rows = await db.select<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name");
  expect(rows.map((r) => r.name)).toEqual(["assignments", "courses", "exam_materials", "exams", "recurring_events", "settings", "study_reviews", "study_sessions", "study_sets", "sync_items"]);
});
test("rejects an unknown status", async () => {
  const db = await openTestDb();
  await expect(db.execute(insert("status", "'maybe'"))).rejects.toThrow(/CHECK/);
});
test("rejects an unknown source", async () => {
  const db = await openTestDb();
  await expect(db.execute(insert("source", "'email'"))).rejects.toThrow(/CHECK/);
});
test("rejects a second row for the same external item", async () => {
  const db = await openTestDb();
  const row = insert("source, external_id", "'canvas', 'event-1'");
  await db.execute(row);
  await expect(db.execute(row)).rejects.toThrow(/UNIQUE/);
});
test("allows many rows without an external id", async () => {
  const db = await openTestDb();
  await db.execute(insert("source", "'manual'"));
  await db.execute(insert("source", "'manual'"));
  expect(await db.select("SELECT id FROM assignments")).toHaveLength(2);
});
test("terms are gone", async () => {
  const columns = await (await openTestDb()).select<{ name: string }>("SELECT name FROM pragma_table_info('courses')");
  expect(columns.map((c) => c.name)).not.toContain("term");
});
