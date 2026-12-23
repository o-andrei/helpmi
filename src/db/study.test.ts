// @vitest-environment node
import { beforeEach, expect, test } from "vitest";
import { saveCourse } from "./courses";
import type { Db } from "./db";
import { deleteEvent, listEvents, saveEvent } from "./events";
import { addMaterial, deleteExam, deleteMaterial, getStudySet, listExams, listMaterials, saveExam, updateStudySet } from "./exams";
import { listSessions, logSession } from "./sessions";
import { listReviews, recordReview } from "./reviews";
import { openTestDb } from "./testDb";
import { EMPTY_SET } from "../study/types";

let db: Db;
beforeEach(async () => {
  db = await openTestDb();
});
const card = (front: string) => ({ id: front, front, back: "b" });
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
  expect(await listExams(db)).toMatchObject([{ id, name: "Midterm 1", examDate: "2026-02-11", sources: 0, flashcards: 0 }]);
  await expect(saveExam(db, { name: " ", courseId: null, examDate: null })).rejects.toThrow("Exam name is required");
});
test("materials and the study set belong to their exam", async () => {
  const id = await saveExam(db, { name: "Midterm", courseId: null, examDate: null });
  await addMaterial(db, id, { bucket: "lecture", name: "a.pdf", text: "A" });
  await addMaterial(db, id, { bucket: "practice", name: "b.pdf", text: "B" });
  const [first] = await listMaterials(db, id);
  await deleteMaterial(db, first.id);
  expect(await listMaterials(db, id)).toMatchObject([{ name: "b.pdf", bucket: "practice", text: "B" }]);
  expect(await getStudySet(db, id)).toEqual(EMPTY_SET);
  expect(await listExams(db)).toMatchObject([{ flashcards: 0, questions: 0, lessons: 0 }]);
  for (const front of ["a", "c"]) await updateStudySet(db, id, (set) => ({ ...set, flashcards: [...set.flashcards, card(front)] }));
  expect((await getStudySet(db, id)).flashcards).toEqual([card("a"), card("c")]);
  expect(await listExams(db)).toMatchObject([{ sources: 1, flashcards: 2, questions: 0 }]);
  await deleteExam(db, id);
  expect(await listExams(db)).toEqual([]);
});
test("a set saved by an older version still opens", async () => {
  const id = await saveExam(db, { name: "Old", courseId: null, examDate: null });
  const old = { flashcards: [{ front: "a", back: "b" }], notes: [], questions: [{ question: "Q", choices: ["x", "y"], answer: 1, explanation: "" }], conceptMap: null, walkthrough: null };
  await db.execute("INSERT INTO study_sets (id, content, updated_at) VALUES (?, ?, 'x')", [id, JSON.stringify(old)]);
  const set = await getStudySet(db, id);
  expect(set).toMatchObject({ flashcards: [{ front: "a" }], questions: [{ type: "choice", prompt: "Q", answers: [1] }], lessons: [] });
  expect((await getStudySet(db, id)).questions[0].id).toBe(set.questions[0].id);
});
test("answers are counted, and set when an item comes back", async () => {
  const id = await saveExam(db, { name: "Mid", courseId: null, examDate: null });
  await recordReview(db, id, "q", "again", new Date(2026, 0, 5));
  await recordReview(db, id, "q", "good", new Date(2026, 0, 6));
  const [review, ...others] = await listReviews(db);
  expect(others).toEqual([]);
  expect(review).toMatchObject({ examId: id, itemId: "q", right: 1, wrong: 1, state: { reps: 2 } });
  expect(new Date(review.due) > new Date(2026, 0, 6, 12)).toBe(true);
});
test("a recurring event round-trips as one row", async () => {
  const course = await saveCourse(db, { name: "S", code: "BIO 101", color: "#000" });
  const id = await saveEvent(db, { ...event, courseId: course.id });
  expect(await listEvents(db)).toEqual([{ ...event, courseId: course.id, id, isAllDay: false, skippedDates: [], notes: "" }]);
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
