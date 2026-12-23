import type { Db } from "../db/db";
import { getSetting, setSetting } from "../db/settings";
import { type Row, type Table, TABLE_NAMES, TABLES } from "../db/transfer";
import { isObject } from "../ingest/aiJson";
import type { Crypto, Locked } from "./crypto";
import { mergeRows } from "./mergeRows";

type Versioned = Locked & { version: number };

/** The online copy. It keeps locked items and counts changes, and cannot read them. */
export interface Remote {
  /** The number of the last change. */
  version(): Promise<number>;
  /** Items changed after `after`, oldest change first. */
  pull(after: number, limit: number): Promise<Versioned[]>;
  /** Saves each item that is still at version `base`, and answers with those. 0 means it is new. */
  push(changes: (Locked & { base: number })[]): Promise<{ id: string; version: number }[]>;
}

const FORMAT = 1;
const PAGE = 100;
const BATCH_CHARACTERS = 4_000_000;
/** The server refuses anything larger. */
const MAX_ITEM = 6_000_000;

interface Known {
  name: string;
  id: string;
  version: number;
  /** Counted inside the encrypted item, so the server cannot pass off an old one as new. */
  revision: number;
  /** The row's updated_at when it was last the same as online, or "" when it must be sent. */
  synced_at: string;
}

// An item from Canvas has another id on every computer, so it goes by its Canvas id.
const nameSql = (table: Table) =>
  `'${table}:' || ${table === "assignments" ? "CASE WHEN t.external_id IS NULL THEN t.id ELSE t.source || ' ' || t.external_id END" : "t.id"}`;
const nameOf = (table: Table, row: Row) => `${table}:${table === "assignments" && row.external_id != null ? `${row.source} ${row.external_id}` : row.id}`;

async function readRows(db: Db, table: Table, names: string[]): Promise<Map<string, Row>> {
  if (!names.length) return new Map();
  const rows = await db.select<Row & { sync_name: string }>(
    `SELECT t.id, ${TABLES[table].map((c) => `t.${c}`).join(", ")}, t.updated_at, t.deleted_at, ${nameSql(table)} AS sync_name
     FROM ${table} AS t WHERE ${nameSql(table)} IN (SELECT value FROM json_each(?))`,
    [JSON.stringify(names)],
  );
  return new Map(rows.map(({ sync_name, ...row }) => [sync_name, row as Row]));
}

/** Writes rows that nobody touched since they were read as `seen`. Answers with the ids it wrote. */
async function writeRows(db: Db, table: Table, rows: (Row & { seen: string | null })[]): Promise<Set<string>> {
  if (!rows.length) return new Set();
  const columns = [...TABLES[table], "updated_at", "deleted_at"];
  const written = await db.select<{ id: string }>(
    `INSERT INTO ${table} (id, ${columns.join(", ")})
     SELECT json_extract(value, '$.id'), ${columns.map((c) => `json_extract(value, '$.${c}')`).join(", ")}
     FROM json_each(?) AS incoming
     WHERE NOT EXISTS (SELECT 1 FROM ${table} AS mine WHERE mine.id = json_extract(incoming.value, '$.id')
                       AND mine.updated_at IS NOT json_extract(incoming.value, '$.seen'))
     ON CONFLICT (id) DO UPDATE SET ${columns.map((c) => `${c} = excluded.${c}`).join(", ")}
     RETURNING id`,
    [JSON.stringify(rows)],
  );
  return new Set(written.map((row) => row.id));
}

async function remember(db: Db, known: Known[]): Promise<void> {
  if (!known.length) return;
  await db.execute(
    `INSERT INTO sync_items (name, id, version, revision, synced_at)
     SELECT json_extract(value, '$.name'), json_extract(value, '$.id'), json_extract(value, '$.version'),
            json_extract(value, '$.revision'), json_extract(value, '$.synced_at')
     FROM json_each(?) WHERE true
     ON CONFLICT (name) DO UPDATE SET id = excluded.id, version = excluded.version, revision = excluded.revision, synced_at = excluded.synced_at`,
    [JSON.stringify(known)],
  );
}

/** Reads an opened item. Null when it is not something Helpmi keeps. */
function readItem(text: string): { table: Table; row: Row; revision: number } | null {
  const item: unknown = JSON.parse(text);
  if (!isObject(item)) return null;
  if (Number(item.format) > FORMAT) throw new Error("Another computer uses a newer version of Helpmi. Update this one to sync.");
  const { table, row } = item;
  if (!TABLE_NAMES.includes(table as Table) || !isObject(row) || typeof row.id !== "string" || typeof row.updated_at !== "string") return null;
  return { table: table as Table, row: row as Row, revision: Number(item.revision) || 0 };
}

/** Brings what changed online into this computer. `isComplete` is false when the user edited something meanwhile. */
async function applyItems(db: Db, crypto: Crypto, key: string, items: Versioned[]): Promise<{ isComplete: boolean; wrote: boolean }> {
  const byId = new Map((await db.select<Known>("SELECT name, id, version, revision, synced_at FROM sync_items")).map((k) => [k.id, k]));
  // This computer's own changes can come back too.
  const news = items.filter((item) => (byId.get(item.id)?.version ?? 0) < item.version);
  const texts = news.length ? await crypto.openItems(key, news.map(({ id, data }) => ({ id, data }))) : [];

  const damaged: Known[] = [];
  const incoming = news.flatMap((item, i) => {
    const text = texts[i];
    const known = byId.get(item.id);
    const read = text === null ? null : readItem(text);
    const isOld = read && known && read.revision <= known.revision;
    // Our own copy replaces one that is damaged or was brought back from the past.
    if (known && (text === null || isOld)) damaged.push({ ...known, version: item.version, synced_at: "" });
    return read && !isOld ? [{ ...read, item, known, name: nameOf(read.table, read.row) }] : [];
  });
  await remember(db, damaged);

  let isComplete = true;
  let wrote = false;
  // In this order, a row comes after the one it belongs to.
  for (const table of TABLE_NAMES) {
    const changes = incoming.filter((c) => c.table === table);
    const local = await readRows(db, table, changes.map((c) => c.name));
    const results = changes.map(({ item, known, name, row, revision }) => {
      const mine = local.get(name);
      const theirs = mine ? { ...row, id: mine.id } : row;
      const isUntouched = !mine || known?.synced_at === mine.updated_at;
      const result = isUntouched ? theirs : mergeRows(table, mine, theirs, !known);
      const now: Known = { name, id: item.id, version: item.version, revision, synced_at: result === theirs ? theirs.updated_at : "" };
      return { now, write: result === mine ? null : { ...result, seen: mine?.updated_at ?? null } };
    });
    const written = await writeRows(db, table, results.flatMap((r) => r.write ?? []));
    const safe = results.filter((r) => !r.write || written.has(r.write.id));
    await remember(db, safe.map((r) => r.now));
    if (safe.length < results.length) isComplete = false;
    if (written.size) wrote = true;
  }
  return { isComplete, wrote };
}

/** Rows that differ from what was last seen online. */
const listChanges = (db: Db) =>
  db.select<{ table: Table; name: string; version: number; revision: number }>(
    TABLE_NAMES.map(
      (table) => `SELECT '${table}' AS "table", ${nameSql(table)} AS name, COALESCE(k.version, 0) AS version, COALESCE(k.revision, 0) + 1 AS revision
                  FROM ${table} AS t LEFT JOIN sync_items AS k ON k.name = ${nameSql(table)}
                  WHERE k.synced_at IS NULL OR k.synced_at <> t.updated_at`,
    ).join("\nUNION ALL\n"),
  );

async function pushChanges(db: Db, remote: Remote, crypto: Crypto, key: string) {
  const changes = await listChanges(db);
  const waiting: { name: string; version: number; revision: number; updatedAt: string; text: string }[] = [];
  for (const table of TABLE_NAMES) {
    const mine = changes.filter((c) => c.table === table);
    const rows = await readRows(db, table, mine.map((c) => c.name));
    for (const { name, version, revision } of mine) {
      const row = rows.get(name);
      if (row) waiting.push({ name, version, revision, updatedAt: row.updated_at, text: JSON.stringify({ format: FORMAT, table, row, revision }) });
    }
  }

  const versions: number[] = [];
  let isRefused = false;
  let tooLarge = 0;
  while (waiting.length) {
    // By size as well as by number, because one item can be a whole book.
    let count = 1;
    let size = waiting[0].text.length;
    while (count < waiting.length && count < PAGE && size + waiting[count].text.length <= BATCH_CHARACTERS) size += waiting[count++].text.length;
    const batch = waiting.splice(0, count);
    const locked = await crypto.lockItems(key, batch.map(({ name, text }) => ({ name, text })));
    const sent = locked.map((item, i) => ({ item, change: batch[i] })).filter(({ item }) => item.data.length <= MAX_ITEM);
    tooLarge += batch.length - sent.length;
    if (!sent.length) continue;
    const saved = new Map((await remote.push(sent.map(({ item, change }) => ({ ...item, base: change.version })))).map((s) => [s.id, s.version]));
    await remember(
      db,
      sent.flatMap(({ item, change }) => {
        const version = saved.get(item.id);
        return version === undefined ? [] : [{ name: change.name, id: item.id, version, revision: change.revision, synced_at: change.updatedAt }];
      }),
    );
    versions.push(...saved.values());
    if (saved.size < sent.length) isRefused = true;
  }
  return { isRefused, tooLarge, versions };
}

export interface SyncOutcome {
  /** Something new arrived on this computer. */
  isChanged: boolean;
  /** Items too large to be kept online. */
  tooLarge: number;
}

/** Brings this computer and the online copy to the same state. Only one may run at a time. */
export async function syncData(db: Db, remote: Remote, crypto: Crypto, key: string): Promise<SyncOutcome> {
  let cursor = Number((await getSetting(db, "sync_cursor")) ?? 0);
  let isChanged = false;

  for (let attempt = 0; attempt < 5; attempt++) {
    if ((await remote.version()) > cursor) {
      const items: Versioned[] = [];
      let last = cursor;
      for (;;) {
        const page = await remote.pull(last, PAGE);
        items.push(...page);
        last = page[page.length - 1]?.version ?? last;
        if (page.length < PAGE) break;
      }
      const { isComplete, wrote } = await applyItems(db, crypto, key, items);
      isChanged ||= wrote;
      if (!isComplete) continue;
      cursor = last;
      await setSetting(db, "sync_cursor", String(cursor));
    }

    const { isRefused, tooLarge, versions } = await pushChanges(db, remote, crypto, key);
    // Without a gap nobody else saved anything in between, so our own changes need not be fetched again.
    if (versions.length && Math.min(...versions) === cursor + 1 && Math.max(...versions) === cursor + versions.length) {
      cursor += versions.length;
      await setSetting(db, "sync_cursor", String(cursor));
    }
    if (!isRefused) return { isChanged, tooLarge };
  }
  throw new Error("Your data kept changing while it was syncing. Try again in a moment.");
}

/** Forgets the online copy, so another account can never be mixed up with this one. The rows themselves stay. */
export async function forgetSync(db: Db): Promise<void> {
  await db.execute("DELETE FROM sync_items");
  await db.execute("DELETE FROM settings WHERE key = 'sync_cursor'");
}

/** Removes everything that syncs from this computer only. */
export async function removeLocalData(db: Db): Promise<void> {
  await forgetSync(db);
  for (const table of [...TABLE_NAMES].reverse()) await db.execute(`DELETE FROM ${table}`);
  await db.execute("VACUUM");
}
