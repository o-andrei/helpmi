import { isObject } from "../ingest/aiJson";
import type { Db } from "./db";
import { getSettings, type SettingKey, setSetting } from "./settings";

const VERSION = 1;

/** Parents before the tables that refer to them. */
export const TABLES = {
  courses: ["name", "code", "color"],
  assignments: ["course_id", "title", "description", "due_at", "weight", "status", "source", "external_id"],
  study_sessions: ["date", "course_id", "minutes", "note", "practiced"],
  exams: ["course_id", "name", "exam_date"],
  exam_materials: ["exam_id", "bucket", "name", "text"],
  study_sets: ["content"],
  study_reviews: ["exam_id", "item_id", "due", "state", "right_count", "wrong_count"],
  recurring_events: ["course_id", "title", "days", "start_time", "end_time", "start_date", "end_date", "skipped_dates", "notes"],
};
export type Table = keyof typeof TABLES;
export type Row = Record<string, unknown> & { id: string; updated_at: string };
export const TABLE_NAMES = Object.keys(TABLES) as Table[];

// An allow-list. The AI address is left out on purpose: a tampered file could use it to collect the user's key.
const PORTABLE_SETTINGS: SettingKey[] = ["name", "theme"];

/** Everything needed to recreate the app elsewhere, except secrets. */
export async function exportData(db: Db): Promise<string> {
  const tables: Record<string, unknown[]> = {};
  for (const table of TABLE_NAMES) tables[table] = await db.select(`SELECT * FROM ${table}`);
  const settings = await getSettings(db);
  return JSON.stringify({
    app: "helpmi",
    version: VERSION,
    exported_at: new Date().toISOString(),
    settings: Object.fromEntries(PORTABLE_SETTINGS.filter((key) => settings[key]).map((key) => [key, settings[key]])),
    tables,
  });
}

/** Checks the whole file before anything is written. */
function readFile(text: string): { tables: Record<Table, Row[]>; settings: Record<string, unknown> } {
  let file: unknown;
  try {
    file = JSON.parse(text);
  } catch {
    file = null;
  }
  if (!isObject(file) || file.app !== "helpmi" || typeof file.version !== "number" || !isObject(file.tables)) {
    throw new Error("This is not a Helpmi file.");
  }
  if (file.version > VERSION) throw new Error("This file is from a newer version of Helpmi. Update the app first.");
  const source = file.tables;
  const tables = Object.fromEntries(
    TABLE_NAMES.map((table) => {
      const rows = source[table] ?? [];
      const valid = Array.isArray(rows) && rows.every((r) => isObject(r) && typeof r.id === "string" && typeof r.updated_at === "string");
      if (!valid) throw new Error("This file is damaged. Nothing was imported.");
      return [table, rows];
    }),
  ) as Record<Table, Row[]>;
  return { tables, settings: isObject(file.settings) ? file.settings : {} };
}

/** An item synced from Canvas on both computers has two ids. Use the local one, so they become one row. */
async function adoptLocalIds(db: Db, rows: Row[]): Promise<Row[]> {
  const local = await db.select<{ id: string; key: string }>(
    "SELECT id, source || ' ' || external_id AS key FROM assignments WHERE external_id IS NOT NULL",
  );
  const ids = new Map(local.map((row) => [row.key, row.id]));
  return rows.map((row) => ({ ...row, id: ids.get(`${row.source} ${row.external_id}`) ?? row.id }));
}

/**
 * Merge keeps local rows and takes the newer version of shared ones. Replace leaves only what is in the file.
 * Each table is written in one statement. Returns how many rows changed.
 */
export async function importData(db: Db, text: string, mode: "merge" | "replace"): Promise<number> {
  const { tables, settings } = readFile(text);
  tables.assignments = await adoptLocalIds(db, tables.assignments);

  let changed = 0;
  for (const table of TABLE_NAMES) {
    const columns = [...TABLES[table], "updated_at", "deleted_at"];
    const written = await db.select(
      `INSERT INTO ${table} (id, ${columns.join(", ")})
       SELECT json_extract(value, '$.id'), ${columns.map((c) => `json_extract(value, '$.${c}')`).join(", ")}
       FROM json_each(?) WHERE true
       ON CONFLICT (id) DO UPDATE SET ${columns.map((c) => `${c} = excluded.${c}`).join(", ")}
       ${mode === "merge" ? `WHERE excluded.updated_at > ${table}.updated_at` : ""}
       RETURNING id`,
      [JSON.stringify(tables[table])],
    );
    changed += written.length;
  }
  // Remove other rows only after the new ones are safely in. They are marked, so other signed-in computers remove them too.
  if (mode === "replace") {
    const now = new Date().toISOString();
    for (const table of TABLE_NAMES) {
      await db.execute(`UPDATE ${table} SET deleted_at = ?, updated_at = ? WHERE deleted_at IS NULL AND id NOT IN (SELECT value FROM json_each(?))`, [
        now,
        now,
        JSON.stringify(tables[table].map((row) => row.id)),
      ]);
    }
  }

  const current = await getSettings(db);
  for (const key of PORTABLE_SETTINGS) {
    const value = settings[key];
    if (typeof value === "string" && (mode === "replace" || !current[key])) await setSetting(db, key, value);
  }
  return changed;
}
