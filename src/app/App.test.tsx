import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { listAssignments, saveAssignment, setStatus } from "../db/assignments";
import { saveCourse } from "../db/courses";
import type { Db } from "../db/db";
import { openTestDb } from "../db/testDb";
import { App } from "./App";

let db: Db;
const user = userEvent.setup();
const blank = { courseId: null, description: "", dueAt: null, weight: null };
const bio101 = { name: "Intro Biology", code: "BIO 101", color: "#3b82f6", term: "Term 1" };

beforeEach(async () => {
  // Monday, January 5 2026, 9am in Los Angeles.
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 0, 5, 9) });
  db = await openTestDb();
});
afterEach(() => vi.useRealTimers());

const nav = (name: string) => user.click(within(screen.getByRole("navigation")).getByRole("button", { name }));
const start = () => render(<App db={db} />);

test("starts on Today", async () => {
  start();
  expect(await screen.findByRole("heading", { level: 1, name: "Good morning" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Today" })).toHaveAttribute("aria-current", "page");
});

test.each([
  ["Calendar", "January 2026"],
  ["Courses", "Courses"],
  ["Exams", "Exam prep"],
  ["Add", "Add"],
  ["Settings", "Settings"],
])("navigates to %s", async (item, heading) => {
  start();
  await nav(item);
  expect(await screen.findByRole("heading", { level: 1, name: heading })).toBeVisible();
  expect(screen.getByRole("button", { name: item })).toHaveAttribute("aria-current", "page");
  expect(screen.getByRole("button", { name: "Today" })).not.toHaveAttribute("aria-current");
});

test("a course can be added and edited", async () => {
  start();
  await nav("Courses");
  await user.click(await screen.findByRole("button", { name: "New course" }));
  await user.type(screen.getByLabelText("Name"), "World History");
  await user.type(screen.getByLabelText("Code"), "HIST 210");
  await user.click(screen.getByRole("button", { name: "Save course" }));
  await user.click(await screen.findByRole("button", { name: /World History/ }));
  await user.click(await screen.findByRole("button", { name: "Edit course" }));
  await user.clear(screen.getByLabelText("Name"));
  await user.type(screen.getByLabelText("Name"), "Modern History");
  await user.click(screen.getByRole("button", { name: "Save course" }));
  expect(await screen.findByRole("heading", { level: 1, name: "Modern History" })).toBeVisible();
});

test("ticking an assignment moves it to Done and it stays there", async () => {
  const { id } = await saveCourse(db, bio101);
  await saveAssignment(db, { ...blank, courseId: id, title: "Homework 3" });
  const view = start();
  await nav("Courses");
  await user.click(await screen.findByRole("button", { name: /Intro Biology/ }));
  const upcoming = await screen.findByRole("region", { name: "Upcoming" });
  await user.click(within(upcoming).getByRole("checkbox", { name: "Homework 3" }));
  expect(await within(await screen.findByRole("region", { name: "Done" })).findByText("Homework 3")).toBeVisible();
  view.unmount();
  expect((await listAssignments(db))[0].status).toBe("done");
});

test("an assignment can be added by hand", async () => {
  await saveCourse(db, bio101);
  start();
  await nav("Add");
  await user.type(await screen.findByLabelText("Title"), "Lab 4");
  await user.selectOptions(screen.getByLabelText("Course"), "BIO 101");
  await user.type(screen.getByLabelText("Due date"), "2026-01-09");
  await user.click(screen.getByRole("button", { name: "Add assignment" }));
  expect(await screen.findByText("Added “Lab 4”.")).toBeVisible();
  expect(await listAssignments(db)).toMatchObject([{ title: "Lab 4", dueAt: "2026-01-09", source: "manual" }]);
});

test("a blank title shows an error and saves nothing", async () => {
  start();
  await nav("Add");
  await user.click(await screen.findByRole("button", { name: "Add assignment" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Title is required");
  expect(await listAssignments(db)).toEqual([]);
});

test("Today shows overdue, today and this week, but not later or done", async () => {
  await saveAssignment(db, { ...blank, title: "late", dueAt: "2026-01-02" });
  await saveAssignment(db, { ...blank, title: "tonight", dueAt: "2026-01-05" });
  await saveAssignment(db, { ...blank, title: "friday", dueAt: "2026-01-09" });
  await saveAssignment(db, { ...blank, title: "next month", dueAt: "2026-02-09" });
  await setStatus(db, (await saveAssignment(db, { ...blank, title: "finished", dueAt: "2026-01-09" })).id, "done");
  start();
  expect(await within(await screen.findByRole("region", { name: "Overdue" })).findByText("late")).toBeVisible();
  expect(within(screen.getByRole("region", { name: "Due today" })).getByText("tonight")).toBeVisible();
  expect(within(screen.getByRole("region", { name: "Due this week" })).getByText("friday")).toBeVisible();
  expect(screen.queryByText("next month")).toBeNull();
  expect(screen.queryByText("finished")).toBeNull();
});

test("the calendar places items on their local date and changes month", async () => {
  await saveAssignment(db, { ...blank, title: "HW 3", dueAt: "2026-01-07T07:59:00Z" });
  start();
  await nav("Calendar");
  const cell = await screen.findByRole("group", { name: "Tuesday, January 6" });
  expect(await within(cell).findByText("HW 3")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Next month" }));
  expect(screen.getByRole("heading", { level: 1, name: "February 2026" })).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Current month" }));
  await user.click(screen.getByRole("button", { name: "Week" }));
  expect(screen.getAllByRole("group", { name: /January/ })).toHaveLength(7);
});
