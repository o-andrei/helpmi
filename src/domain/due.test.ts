import { expect, test } from "vitest";
import { formatDue, localDateOf } from "./due";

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
