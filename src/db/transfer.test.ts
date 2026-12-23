// @vitest-environment node
import { beforeEach, expect, test } from "vitest";
import { applyDrafts } from "../ingest/sync";
import { deleteAssignment, listAssignments, saveAssignment } from "./assignments";
import { listCourses, saveCourse } from "./courses";
import type { Db } from "./db";
import { saveEvent } from "./events";
import { addMaterial, saveExam, updateStudySet } from "./exams";
import { recordReview } from "./reviews";
import { logSession } from "./sessions";
import { getSettings, setSetting } from "./settings";
import { openTestDb } from "./testDb";
import { exportData, importData } from "./transfer";

const TABLES = ["courses", "assignments", "study_sessions", "exams", "exam_materials", "study_sets", "study_reviews", "recurring_events"];
const dump = async (db: Db) => Promise.all(TABLES.map((t) => db.select(`SELECT * FROM ${t} ORDER BY id`)));
const draft = { externalId: "event-assignment-1", title: "HW", description: "", dueAt: null, courseHint: null, weight: null };
const plain = { courseId: null, description: "", dueAt: null, weight: 2.5 };

let mac: Db;
let pc: Db;
beforeEach(async () => {
  [mac, pc] = [await openTestDb(), await openTestDb()];
  const { id: courseId } = await saveCourse(mac, { name: "Biology", code: "BIO 101", color: "#000" });
  await saveAssignment(mac, { ...plain, courseId, title: "It's “quoted”" });
  await applyDrafts(mac, "canvas", [draft]);
  await logSession(mac, { date: "2026-01-05", courseId, minutes: 5, learned: "x", practiced: "y" });
  const exam = await saveExam(mac, { name: "Mid", courseId, examDate: null });
  await addMaterial(mac, exam, { bucket: "lecture", name: "a", text: "b" });
  await updateStudySet(mac, exam, (set) => ({ ...set, flashcards: [{ id: "c1", front: "a", back: "b" }] }));
  await recordReview(mac, exam, "c1", "good", new Date());
  await saveEvent(mac, { courseId, title: "L", days: [1], startTime: "10:00", endTime: "11:00", startDate: "2026-01-05", endDate: "2026-02-05" });
});

test("everything moves to another computer, and a second import changes nothing", async () => {
  const file = await exportData(mac);
  expect(await importData(pc, file, "merge")).toBeGreaterThan(0);
  expect(await dump(pc)).toEqual(await dump(mac));
  expect(await importData(pc, file, "merge")).toBe(0);
});
test("secrets are never exported, and never imported", async () => {
  await setSetting(mac, "ai_api_key", "sk-secret");
  await setSetting(mac, "canvas_ics_url", "https://canvas/user_secret.ics");
  await setSetting(mac, "theme", "dark");
  const file = await exportData(mac);
  expect(file).not.toContain("secret");
  const tampered = JSON.parse(file);
  tampered.settings = { theme: "dark", ai_base_url: "https://evil.example" };
  await importData(pc, JSON.stringify(tampered), "merge");
  expect(await getSettings(pc)).toEqual({ theme: "dark" });
});
test("merging keeps local rows and the newer version of shared ones", async () => {
  const file = await exportData(mac);
  await importData(pc, file, "merge");
  await saveAssignment(pc, { ...plain, title: "Only here" });
  await new Promise((r) => setTimeout(r, 5));
  const [course] = await listCourses(pc);
  await saveCourse(pc, { ...course, name: "Renamed here" }, course.id);
  await importData(pc, file, "merge");
  expect((await listCourses(pc))[0].name).toBe("Renamed here");
  expect((await listAssignments(pc)).map((a) => a.title)).toContain("Only here");
});
test("the same Canvas item synced on both computers stays one item", async () => {
  await applyDrafts(pc, "canvas", [draft]);
  await importData(pc, await exportData(mac), "merge");
  expect((await listAssignments(pc)).filter((a) => a.externalId === draft.externalId)).toHaveLength(1);
});
test("deletions travel too", async () => {
  await importData(pc, await exportData(mac), "merge");
  await new Promise((r) => setTimeout(r, 5));
  await deleteAssignment(mac, (await listAssignments(mac))[0].id);
  await importData(pc, await exportData(mac), "merge");
  expect(await listAssignments(pc)).toHaveLength(1);
});
test("replacing leaves exactly what is in the file", async () => {
  await applyDrafts(pc, "canvas", [draft]);
  await saveAssignment(pc, { ...plain, title: "Only here" });
  await saveExam(pc, { name: "Only here", courseId: (await saveCourse(pc, { name: "Old", code: "", color: "#1" })).id, examDate: null });
  await importData(pc, await exportData(mac), "replace");
  expect((await listAssignments(pc)).map((a) => a.title).sort()).toEqual(["HW", "It's “quoted”"]);
  expect(await listCourses(pc)).toHaveLength(1);
});
test.each([
  ["not json", "not a Helpmi file"],
  ["{}", "not a Helpmi file"],
  [JSON.stringify({ app: "helpmi", version: 99, tables: {} }), "newer version"],
  [JSON.stringify({ app: "helpmi", version: 1, tables: { courses: [{ name: "no id" }] } }), "damaged"],
])("%s is refused and nothing changes", async (file, message) => {
  const before = await dump(mac);
  await expect(importData(mac, file, "replace")).rejects.toThrow(message);
  expect(await dump(mac)).toEqual(before);
});
test("a file from before terms were removed still imports", async () => {
  const [mac, pc] = [await openTestDb(), await openTestDb()];
  await saveCourse(mac, { name: "Biology", code: "BIO 101", color: "#000" });
  const file = (await exportData(mac)).replace('"code"', '"term": "Fall", "code"');
  expect(file).toContain("Fall");
  await importData(pc, file, "merge");
  expect(await listCourses(pc)).toMatchObject([{ name: "Biology", code: "BIO 101" }]);
});
