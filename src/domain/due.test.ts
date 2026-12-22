import { expect, test } from "vitest";
import { bucketFor, endOfThisWeek, formatDue, localDateOf, splitDueAt, toDueAt } from "./due";

const monday = new Date(2026, 0, 5, 9, 0);

test("a UTC time maps to its local calendar date", () => {
  expect(localDateOf("2026-01-07T07:59:00Z")).toBe("2026-01-06");
});
test("a date without a time stays on its date", () => {
  expect(localDateOf("2026-01-06")).toBe("2026-01-06");
});
test.each([
  ["2026-01-07T07:59:00Z", "Due Tue 11:59pm"],
  ["2026-01-09", "Due Fri"],
  ["2026-01-21T07:59:00Z", "Due Jan 20, 11:59pm"],
  ["2026-02-03", "Due Feb 3"],
  ["2026-01-04", "Due Jan 4"],
  ["2026-01-12", "Due Jan 12"],
  [null, "No due date"],
])("formats %s as %s", (dueAt, label) => {
  expect(formatDue(dueAt, monday)).toBe(label);
});

test.each([
  ["Monday morning", new Date(2026, 0, 5, 9), new Date(2026, 0, 12, 12)],
  ["Monday afternoon", new Date(2026, 0, 5, 15), new Date(2026, 0, 12, 12)],
  ["Wednesday", new Date(2026, 0, 7, 9), new Date(2026, 0, 12, 12)],
  ["Saturday", new Date(2026, 0, 10, 9), new Date(2026, 0, 12, 12)],
  ["Sunday", new Date(2026, 0, 11, 23, 30), new Date(2026, 0, 12, 12)],
  ["the end of a month", new Date(2026, 0, 31, 9), new Date(2026, 1, 2, 12)],
  ["a daylight-saving weekend", new Date(2026, 2, 7, 9), new Date(2026, 2, 9, 12)],
])("this week ends at noon on the coming Monday, from %s", (_, now, end) => {
  expect(endOfThisWeek(now)).toEqual(end);
});

const saturday = new Date(2026, 0, 10, 9, 0);
test.each([
  [null, "noDate"],
  ["2026-01-10T16:59:00Z", "overdue"], // Sat 8:59am
  ["2026-01-09", "overdue"],
  ["2026-01-10", "today"],
  ["2026-01-12T17:00:00Z", "thisWeek"], // Mon 9am
  ["2026-01-12T20:00:00Z", "later"], // Mon noon
  ["2026-01-12", "later"], // Mon, no time: due by end of day
])("on Saturday, %s is %s", (dueAt, bucket) => {
  expect(bucketFor(dueAt, saturday)).toBe(bucket);
});

test("a date and time become a UTC due time, and split back", () => {
  expect(toDueAt("2026-01-06", "23:59")).toBe("2026-01-07T07:59:00Z");
  expect(toDueAt("2026-01-06", "")).toBe("2026-01-06");
  expect(toDueAt("", "10:00")).toBeNull();
  expect(splitDueAt("2026-01-07T07:59:00Z")).toEqual({ date: "2026-01-06", time: "23:59" });
  expect(splitDueAt("2026-01-06")).toEqual({ date: "2026-01-06", time: "" });
  expect(splitDueAt(null)).toEqual({ date: "", time: "" });
});
