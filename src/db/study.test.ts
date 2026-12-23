// @vitest-environment node
import { beforeEach, expect, test } from "vitest";
import { saveCourse } from "./courses";
import type { Db } from "./db";
import { deleteEvent, listEvents, saveEvent } from "./events";
import { addMaterial, deleteExam, deleteMaterial, getStudySet, listExams, listMaterials, saveExam, saveStudySet } from "./exams";
import { listSessions, logSession } from "./sessions";
import { openTestDb } from "./testDb";

let db: Db;
beforeEach(async () => {
  db = await openTestDb();
});
const set = { flashcards: [{ front: "a", back: "b" }], notes: [], questions: [], conceptMap: null, walkthrough: null };
const event = { courseId: null, title: "Lecture", days: [1, 3, 5], startTime: "10:15", endTime: "11:05", startDate: "2026-01-05", endDate: "2026-03-13" };

test("a study session round-trips", async () => {
  await logSession(db, { date: "2026-01-05", courseId: null, minutes: 45, learned: "Cells", practiced: "" });
  expect(await listSessions(db)).toMatchObject([{ date: "2026-01-05", minutes: 45, learned: "Cells", practiced: "" }]);
});
test("an empty session or bad minutes are refused", async () => {
  const session = { date: "2026-01-05", courseId: null, minutes: 0, learned: " ", practiced: "" };
  await expect(logSession(db, session)).rejects.toThrow("Write what you learned or practiced");
  await expect(logSession(db, { ...session, learned: "x", minutes: -5 })).rejects.toThrow("Minutes");
  await expect(logSession(db, { ...session, learned: "x", minutes: 1.5 })).rejects.toThrow("Minutes");
});
test("an exam can be created with only a name, then edited", async () => {
  const id = await saveExam(db, { name: "Midterm", courseId: null, examDate: null });
  await saveExam(db, { name: "Midterm 1", courseId: null, examDate: "2026-02-11" }, id);
  expect(await listExams(db)).toMatchObject([{ id, name: "Midterm 1", examDate: "2026-02-11", sources: 0, flashcards: null }]);
  await expect(saveExam(db, { name: " ", courseId: null, examDate: null })).rejects.toThrow("Exam name is required");
});
test("materials and the study set belong to their exam", async () => {
  const id = await saveExam(db, { name: "Midterm", courseId: null, examDate: null });
  await addMaterial(db, id, { bucket: "lecture", name: "a.pdf", text: "A" });
  await addMaterial(db, id, { bucket: "practice", name: "b.pdf", text: "B" });
  const [first] = await listMaterials(db, id);
  await deleteMaterial(db, first.id);
  expect(await listMaterials(db, id)).toMatchObject([{ name: "b.pdf", bucket: "practice", text: "B" }]);
  expect(await getStudySet(db, id)).toBeNull();
  await saveStudySet(db, id, set);
  await saveStudySet(db, id, { ...set, flashcards: [...set.flashcards, { front: "c", back: "d" }] });
  expect((await getStudySet(db, id))?.flashcards).toHaveLength(2);
  expect(await listExams(db)).toMatchObject([{ sources: 1, flashcards: 2 }]);
  await deleteExam(db, id);
  expect(await listExams(db)).toEqual([]);
});
test("a recurring event round-trips as one row", async () => {
  const course = await saveCourse(db, { name: "S", code: "BIO 101", color: "#000" });
  const id = await saveEvent(db, { ...event, courseId: course.id });
  expect(await listEvents(db)).toEqual([{ ...event, courseId: course.id, id, skippedDates: [], notes: "" }]);
  await saveEvent(db, { ...event, days: [2] }, id);
  expect(await listEvents(db)).toMatchObject([{ id, days: [2], courseId: null }]);
  await deleteEvent(db, id);
  expect(await listEvents(db)).toEqual([]);
});
test.each([
  [{ title: "" }, "Title"],
  [{ days: [] }, "day"],
  [{ endTime: "10:00" }, "end time"],
  [{ startTime: "" }, "time"],
  [{ endDate: "2026-01-01" }, "last date"],
  [{ startDate: "" }, "date"],
])("an event with %j is refused", async (patch, message) => {
  await expect(saveEvent(db, { ...event, ...patch })).rejects.toThrow(message);
});
test("an event keeps its notes", async () => {
  const id = await saveEvent(db, { ...event, notes: " Room 12 " });
  expect(await listEvents(db)).toMatchObject([{ notes: "Room 12" }]);
  await saveEvent(db, { ...event, notes: "Room 14" }, id);
  expect(await listEvents(db)).toMatchObject([{ notes: "Room 14" }]);
});
