// @vitest-environment node
import { beforeEach, expect, test } from "vitest";
import { deleteAssignment, listAssignments, saveAssignment, setStatus } from "../db/assignments";
import { listCourses, saveCourse } from "../db/courses";
import type { Db } from "../db/db";
import { addMaterial, getStudySet, listExams, saveExam, updateStudySet } from "../db/exams";
import { recordReview } from "../db/reviews";
import { setSetting } from "../db/settings";
import { openTestDb } from "../db/testDb";
import { exportData, importData } from "../db/transfer";
import { applyDrafts } from "../ingest/sync";
import { forgetSync, removeLocalData, syncData } from "./engine";
import { fakeCrypto, fakeRemote } from "./fakes";

const TABLES = ["courses", "assignments", "study_sessions", "exams", "exam_materials", "study_sets", "study_reviews", "recurring_events"];
const dump = async (db: Db) => Promise.all(TABLES.map((t) => db.select(`SELECT * FROM ${t} ORDER BY id`)));
const plain = { courseId: null, description: "", dueAt: null, weight: null };
const draft = { externalId: "event-assignment-1", title: "HW", description: "", dueAt: null, courseHint: null, weight: null };
const course = (name: string) => ({ name, code: "", color: "#000" });
const card = (id: string) => ({ id, front: id, back: `back of ${id}` });
// Times are kept to the millisecond.
const later = () => new Promise((r) => setTimeout(r, 4));

let mac: Db;
let pc: Db;
let online: ReturnType<typeof fakeRemote>;
const sync = async (...dbs: Db[]) => {
  let result = { isChanged: false, tooLarge: 0 };
  for (const db of dbs) {
    await later();
    result = await syncData(db, online.remote, fakeCrypto, "k");
    await later();
  }
  return result;
};
const titles = async (db: Db) => (await listAssignments(db)).map((a) => a.title).sort();
const cardsOf = async (db: Db, exam: string) => (await getStudySet(db, exam)).flashcards;
const addCard = (db: Db, exam: string, id: string) => updateStudySet(db, exam, (set) => ({ ...set, flashcards: [...set.flashcards, card(id)] }));

beforeEach(async () => {
  [mac, pc] = [await openTestDb(), await openTestDb()];
  online = fakeRemote();
});

test("everything reaches the other computer, and syncing again does nothing", async () => {
  const { id: courseId } = await saveCourse(mac, { name: "Biology", code: "BIO 101", color: "#000" });
  await saveAssignment(mac, { ...plain, courseId, title: "It's “quoted”" });
  const exam = await saveExam(mac, { name: "Mid", courseId, examDate: null });
  await addMaterial(mac, exam, { bucket: "lecture", name: "a", text: "b" });
  await addCard(mac, exam, "c1");
  await recordReview(mac, exam, "c1", "good", new Date());
  expect(await sync(mac)).toEqual({ isChanged: false, tooLarge: 0 });
  expect(await sync(pc)).toEqual({ isChanged: true, tooLarge: 0 });
  expect(await dump(pc)).toEqual(await dump(mac));

  const calls = { ...online.calls };
  expect(await sync(mac)).toEqual({ isChanged: false, tooLarge: 0 });
  expect(await sync(pc)).toEqual({ isChanged: false, tooLarge: 0 });
  expect(online.calls).toEqual(calls);
});

test("only study data is sent, never secrets", async () => {
  await setSetting(mac, "ai_api_key", "sk-secret");
  await setSetting(mac, "canvas_ics_url", "https://canvas/secret.ics");
  await saveCourse(mac, course("Biology"));
  const texts: string[] = [];
  const spy = { ...fakeCrypto, lockItems: (key: string, items: { name: string; text: string }[]) => (texts.push(...items.map((i) => i.text)), fakeCrypto.lockItems(key, items)) };
  await syncData(mac, online.remote, spy, "k");
  expect(texts).toHaveLength(1);
  expect(texts[0]).not.toContain("secret");
  expect(JSON.stringify([...online.items.values()])).not.toMatch(/Biology|courses/);
});

test("the newer change wins, whichever computer syncs first", async () => {
  const { id } = await saveCourse(mac, course("Old"));
  await sync(mac, pc);
  await saveCourse(pc, course("From pc"), id);
  await later();
  await saveCourse(mac, course("From mac"), id);
  await sync(pc, mac, pc);
  for (const db of [mac, pc]) expect((await listCourses(db))[0].name).toBe("From mac");

  await saveCourse(mac, course("Early"), id);
  await later();
  await saveCourse(pc, course("Late"), id);
  await sync(pc, mac);
  for (const db of [mac, pc]) expect((await listCourses(db))[0].name).toBe("Late");
});

test("a study set changed on both computers keeps the work of both", async () => {
  const exam = await saveExam(mac, { name: "Mid", courseId: null, examDate: null });
  await addCard(mac, exam, "shared");
  await sync(mac, pc);
  await addCard(mac, exam, "mac");
  await later();
  await updateStudySet(pc, exam, (set) => ({ ...set, flashcards: [{ ...card("shared"), back: "better" }, card("pc")] }));
  await sync(mac, pc, mac);
  for (const db of [mac, pc]) {
    const cards = await cardsOf(db, exam);
    expect(cards.map((c) => c.id).sort()).toEqual(["mac", "pc", "shared"]);
    expect(cards.find((c) => c.id === "shared")?.back).toBe("better");
  }
  expect(await dump(pc)).toEqual(await dump(mac));
});

test("deletions travel, and a card deleted on one computer stays deleted", async () => {
  await saveAssignment(mac, { ...plain, title: "Lab" });
  const exam = await saveExam(mac, { name: "Mid", courseId: null, examDate: null });
  await addCard(mac, exam, "a");
  await addCard(mac, exam, "b");
  await sync(mac, pc);
  await deleteAssignment(pc, (await listAssignments(pc))[0].id);
  await updateStudySet(pc, exam, (set) => ({ ...set, flashcards: [card("a")] }));
  await sync(pc, mac);
  expect(await titles(mac)).toEqual([]);
  expect(await cardsOf(mac, exam)).toEqual([card("a")]);
});

test("a Canvas item read on both computers stays one item and keeps its tick", async () => {
  await applyDrafts(mac, "canvas", [draft]);
  await setStatus(mac, (await listAssignments(mac))[0].id, "done");
  await sync(mac);
  await applyDrafts(pc, "canvas", [draft]);
  await sync(pc, mac);
  for (const db of [mac, pc]) expect(await listAssignments(db)).toMatchObject([{ title: "HW", status: "done" }]);
  await setStatus(pc, (await listAssignments(pc))[0].id, "todo");
  await sync(pc, mac);
  expect(await listAssignments(mac)).toMatchObject([{ status: "todo" }]);
});

test("an edit made while syncing is not lost", async () => {
  const { id } = await saveCourse(mac, course("Old"));
  await sync(mac, pc);
  await saveCourse(mac, course("From mac"), id);
  await sync(mac);
  // The edit lands after the row was read and before it is written.
  let isArmed = true;
  const racing: Db = {
    ...pc,
    select: async <T>(sql: string, args?: unknown[]) => {
      if (isArmed && sql.startsWith("INSERT INTO courses")) {
        isArmed = false;
        await saveCourse(pc, course("Typed meanwhile"), id);
      }
      return pc.select<T>(sql, args);
    },
  };
  await syncData(racing, online.remote, fakeCrypto, "k");
  expect(isArmed).toBe(false);
  await sync(mac);
  for (const db of [mac, pc]) expect((await listCourses(db))[0].name).toBe("Typed meanwhile");
});

test("a change another computer saved in between is merged, not overwritten", async () => {
  const exam = await saveExam(mac, { name: "Mid", courseId: null, examDate: null });
  await addCard(mac, exam, "shared");
  await sync(mac, pc);
  await addCard(mac, exam, "mac");
  await addCard(pc, exam, "pc");
  let isArmed = true;
  await syncData(
    mac,
    {
      ...online.remote,
      push: async (changes) => {
        if (isArmed) {
          isArmed = false;
          await sync(pc);
        }
        return online.remote.push(changes);
      },
    },
    fakeCrypto,
    "k",
  );
  expect((await cardsOf(mac, exam)).map((c) => c.id).sort()).toEqual(["mac", "pc", "shared"]);
});

test("a damaged item is replaced by a good copy, and does not stop the rest", async () => {
  await saveCourse(mac, course("Biology"));
  await sync(mac);
  await saveAssignment(mac, { ...plain, title: "Lab" });
  const [id] = online.items.keys();
  await online.remote.push([{ id, data: "junk", base: 1 }]);
  await sync(pc);
  expect(await listCourses(pc)).toEqual([]);
  await sync(mac, pc);
  expect((await listCourses(pc)).map((c) => c.name)).toEqual(["Biology"]);
  expect(await titles(pc)).toEqual(["Lab"]);
});

test("an old item brought back by the server is refused and replaced", async () => {
  const { id } = await saveCourse(mac, course("Old"));
  await sync(mac, pc);
  const [old] = [...online.items.values()];
  await saveCourse(mac, course("New"), id);
  await sync(mac, pc);
  await online.remote.push([{ ...old, base: 2 }]);
  await sync(pc, mac);
  for (const db of [mac, pc]) expect((await listCourses(db))[0].name).toBe("New");
});

test("many items arrive whole, and one that is too large is counted, not fatal", async () => {
  const exam = await saveExam(mac, { name: "Mid", courseId: null, examDate: null });
  for (let i = 0; i < 230; i++) await saveAssignment(mac, { ...plain, title: `A${i}` });
  await addMaterial(mac, exam, { bucket: "lecture", name: "book", text: "x".repeat(6_000_001) });
  expect(await sync(mac)).toEqual({ isChanged: false, tooLarge: 1 });
  await sync(pc);
  expect(await titles(pc)).toHaveLength(230);
  expect(await listExams(pc)).toHaveLength(1);
});

test("replacing everything from a file reaches the other computer", async () => {
  await saveAssignment(mac, { ...plain, title: "Keep" });
  const file = await exportData(mac);
  await saveAssignment(mac, { ...plain, title: "Extra" });
  await sync(mac, pc);
  await importData(mac, file, "replace");
  await sync(mac, pc);
  for (const db of [mac, pc]) expect(await titles(db)).toEqual(["Keep"]);
});

test("removing the data from this computer keeps the online copy", async () => {
  await saveAssignment(mac, { ...plain, title: "Lab" });
  await sync(mac);
  await removeLocalData(mac);
  expect(await titles(mac)).toEqual([]);
  await sync(mac);
  expect(await titles(mac)).toEqual(["Lab"]);
});

test("another account gets everything on this computer, not just what changed", async () => {
  await saveAssignment(mac, { ...plain, title: "Lab" });
  await sync(mac);
  await forgetSync(mac);
  online = fakeRemote();
  await sync(mac);
  expect(online.items.size).toBe(1);
});
