// @vitest-environment node
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { deleteAssignment, listAssignments, saveAssignment, setStatus } from "./assignments";
import { deleteCourse, listCourses, saveCourse } from "./courses";
import type { Db } from "./db";
import { openTestDb } from "./testDb";

const course = { name: "Intro Biology", code: "BIO 101", color: "#3b82f6", term: "Term 1" };
const homework = { courseId: null, title: "HW 3", description: "Lists", dueAt: "2026-01-07T07:59:00Z", weight: 15 };

let db: Db;
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-01-05T17:00:00Z") });
  db = await openTestDb();
});
afterEach(() => vi.useRealTimers());

test("a saved course round-trips", async () => {
  const saved = await saveCourse(db, course);
  expect(saved).toMatchObject(course);
  expect(await listCourses(db)).toEqual([saved]);
});
test("saving a course with its id updates it in place", async () => {
  const { id } = await saveCourse(db, course);
  await saveCourse(db, { ...course, name: "Biology" }, id);
  expect(await listCourses(db)).toEqual([expect.objectContaining({ id, name: "Biology" })]);
});
test("a saved assignment round-trips with defaults", async () => {
  const saved = await saveAssignment(db, homework);
  expect(saved).toMatchObject({ ...homework, status: "todo", source: "manual", externalId: null });
  expect(await listAssignments(db)).toEqual([saved]);
});
test("updating an assignment keeps its status and advances updatedAt", async () => {
  const first = await saveAssignment(db, homework);
  await setStatus(db, first.id, "done");
  vi.setSystemTime(new Date("2026-01-05T18:00:00Z"));
  const second = await saveAssignment(db, { ...homework, title: "HW 3b" }, first.id);
  expect(second).toMatchObject({ id: first.id, title: "HW 3b", status: "done", updatedAt: "2026-01-05T18:00:00.000Z" });
});
test("titles are trimmed and a blank one is rejected", async () => {
  expect((await saveAssignment(db, { ...homework, title: " HW " })).title).toBe("HW");
  await expect(saveAssignment(db, { ...homework, title: "  " })).rejects.toThrow("Title is required");
});
test("a blank course name is rejected", async () => {
  await expect(saveCourse(db, { ...course, name: " " })).rejects.toThrow("Course name is required");
});
test("a deleted assignment is hidden but keeps its row", async () => {
  const { id } = await saveAssignment(db, homework);
  await deleteAssignment(db, id);
  expect(await listAssignments(db)).toEqual([]);
  expect(await db.select("SELECT deleted_at FROM assignments")).toEqual([{ deleted_at: "2026-01-05T17:00:00.000Z" }]);
});
test("saving over a deleted assignment fails", async () => {
  const { id } = await saveAssignment(db, homework);
  await deleteAssignment(db, id);
  await expect(saveAssignment(db, homework, id)).rejects.toThrow("Assignment not found");
});
test("deleting a course keeps its assignments without a course", async () => {
  const { id } = await saveCourse(db, course);
  await saveAssignment(db, { ...homework, courseId: id });
  await deleteCourse(db, id);
  expect(await listCourses(db)).toEqual([]);
  expect(await listAssignments(db)).toEqual([expect.objectContaining({ title: "HW 3", courseId: null })]);
});
test("assignments can be listed for one course", async () => {
  const { id } = await saveCourse(db, course);
  await saveAssignment(db, { ...homework, courseId: id });
  await saveAssignment(db, { ...homework, title: "Other" });
  expect((await listAssignments(db, { courseId: id })).map((a) => a.title)).toEqual(["HW 3"]);
});
test("assignments sort by when they are due locally, undated last", async () => {
  await saveAssignment(db, { ...homework, title: "undated", dueAt: null });
  await saveAssignment(db, { ...homework, title: "tue, no time", dueAt: "2026-01-06" });
  await saveAssignment(db, { ...homework, title: "tue 9am", dueAt: "2026-01-06T17:00:00Z" });
  await saveAssignment(db, { ...homework, title: "mon 11:59pm", dueAt: "2026-01-06T07:59:00Z" });
  expect((await listAssignments(db)).map((a) => a.title)).toEqual(["mon 11:59pm", "tue 9am", "tue, no time", "undated"]);
});
