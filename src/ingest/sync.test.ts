// @vitest-environment node
import { beforeEach, expect, test, vi } from "vitest";
import { deleteAssignment, listAssignments, saveAssignment, setStatus } from "../db/assignments";
import { saveCourse } from "../db/courses";
import type { Db } from "../db/db";
import { getSetting, setSetting } from "../db/settings";
import { openTestDb } from "../db/testDb";
import { normalizeFeedUrl, syncCanvas } from "./canvas";
import type { AssignmentDraft } from "./draft";
import { applyDrafts } from "./sync";

const draft: AssignmentDraft = { externalId: "event-assignment-1", title: "HW 3", description: "", dueAt: "2026-01-06", courseHint: "BIO 101 A", weight: null };
const URL_ = "https://canvas.example.edu/feeds/calendars/user_SECRET.ics";
const ICS = "BEGIN:VCALENDAR\nVERSION:2.0\nBEGIN:VEVENT\nUID:event-assignment-1\nDTSTART;VALUE=DATE:20260106\nSUMMARY:HW 3 [BIO 101]\nEND:VEVENT\nEND:VCALENDAR";
const bio = { name: "Biology", code: "BIO 101", color: "#000", term: "" };

let db: Db;
beforeEach(async () => {
  db = await openTestDb();
});
const rows = () => db.select("SELECT * FROM assignments ORDER BY id");

test("a second identical sync changes nothing", async () => {
  expect(await applyDrafts(db, "canvas", [draft])).toEqual({ created: 1, updated: 0, unchanged: 0 });
  const before = await rows();
  await new Promise((r) => setTimeout(r, 5));
  expect(await applyDrafts(db, "canvas", [draft])).toEqual({ created: 0, updated: 0, unchanged: 1 });
  expect(await rows()).toEqual(before);
});
test("a moved due date updates while status and weight survive", async () => {
  await applyDrafts(db, "canvas", [draft]);
  const [item] = await listAssignments(db);
  await saveAssignment(db, { ...item, weight: 10 }, item.id);
  await setStatus(db, item.id, "done");
  expect(await applyDrafts(db, "canvas", [{ ...draft, dueAt: "2026-01-08" }])).toMatchObject({ updated: 1 });
  expect(await listAssignments(db)).toMatchObject([{ id: item.id, dueAt: "2026-01-08", status: "done", weight: 10 }]);
});
test("losing its due date counts as a change", async () => {
  await applyDrafts(db, "canvas", [draft]);
  expect(await applyDrafts(db, "canvas", [{ ...draft, dueAt: null }])).toMatchObject({ updated: 1 });
});
test("a deleted item stays deleted", async () => {
  await applyDrafts(db, "canvas", [draft]);
  await deleteAssignment(db, (await listAssignments(db))[0].id);
  await applyDrafts(db, "canvas", [{ ...draft, title: "Renamed" }]);
  expect(await listAssignments(db)).toEqual([]);
});
test("an item missing from the feed is kept", async () => {
  await applyDrafts(db, "canvas", [draft]);
  await applyDrafts(db, "canvas", []);
  expect(await listAssignments(db)).toHaveLength(1);
});
test("links a course by code, but not one whose code only starts the same", async () => {
  await saveCourse(db, { ...bio, code: "BIO 10" });
  const { id } = await saveCourse(db, { ...bio, code: "bio101" });
  await applyDrafts(db, "canvas", [draft]);
  expect((await listAssignments(db))[0].courseId).toBe(id);
});
test("a course added later is linked on the next sync, and a chosen course is kept", async () => {
  await applyDrafts(db, "canvas", [draft]);
  expect((await listAssignments(db))[0].courseId).toBeNull();
  const { id } = await saveCourse(db, bio);
  await applyDrafts(db, "canvas", [draft]);
  expect((await listAssignments(db))[0].courseId).toBe(id);
  const other = await saveCourse(db, { ...bio, code: "X 1" });
  const [item] = await listAssignments(db);
  await saveAssignment(db, { ...item, courseId: other.id }, item.id);
  expect(await applyDrafts(db, "canvas", [draft])).toMatchObject({ unchanged: 1 });
  expect((await listAssignments(db))[0].courseId).toBe(other.id);
});

test("feed links are normalized and unsafe ones rejected", () => {
  expect(normalizeFeedUrl(" webcal://canvas.example.edu/a.ics ")).toBe("https://canvas.example.edu/a.ics");
  expect(normalizeFeedUrl(URL_)).toBe(URL_);
  for (const bad of ["http://canvas.example.edu/a.ics", "file:///etc/passwd", "hello"]) {
    expect(() => normalizeFeedUrl(bad)).toThrow("https://");
  }
});
test("syncing without a link does nothing", async () => {
  const get = vi.fn();
  expect(await syncCanvas(db, get)).toBeNull();
  expect(get).not.toHaveBeenCalled();
});
test("a sync saves items and the time", async () => {
  await setSetting(db, "canvas_ics_url", URL_);
  expect(await syncCanvas(db, async () => new Response(ICS))).toEqual({ created: 1, updated: 0, unchanged: 0 });
  expect(await getSetting(db, "last_synced_at")).toMatch(/^\d{4}-/);
});
test.each([
  ["offline", async () => Promise.reject(new Error(`error sending request for url (${URL_})`))],
  ["refused", async () => new Response("no", { status: 404 })],
  ["a login page", async () => new Response("<html>Log in</html>")],
])("when the feed is %s, nothing changes and the link is not leaked", async (_, get) => {
  await setSetting(db, "canvas_ics_url", URL_);
  await applyDrafts(db, "canvas", [draft]);
  const before = await rows();
  const error = await syncCanvas(db, get).catch((e: Error) => e);
  expect(error).toBeInstanceOf(Error);
  expect((error as Error).message).not.toContain("SECRET");
  expect(await rows()).toEqual(before);
  expect(await getSetting(db, "last_synced_at")).toBeNull();
});
test("overlapping syncs fetch once", async () => {
  await setSetting(db, "canvas_ics_url", URL_);
  const get = vi.fn(async () => new Response(ICS));
  await Promise.all([syncCanvas(db, get), syncCanvas(db, get)]);
  expect(get).toHaveBeenCalledTimes(1);
});
