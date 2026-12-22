import { expect, test } from "vitest";
import { currentStreak } from "./streak";

test.each([
  ["nothing logged", [], 0],
  ["today only", ["2026-01-05"], 1],
  ["today not logged yet keeps yesterday's streak", ["2026-01-03", "2026-01-04"], 2],
  ["a missed day ends it", ["2026-01-02", "2026-01-03"], 0],
  ["a gap inside", ["2026-01-02", "2026-01-04", "2026-01-05"], 2],
  ["two logs in a day count once", ["2026-01-04", "2026-01-05", "2026-01-05"], 2],
  ["across a year", ["2026-01-05", "2026-01-04", "2026-01-03", "2026-01-02", "2026-01-01", "2025-12-31"], 6],
])("%s", (_, dates, streak) => expect(currentStreak(dates, "2026-01-05")).toBe(streak));
test("daylight saving does not break it", () => {
  expect(currentStreak(["2026-03-07", "2026-03-08", "2026-03-09"], "2026-03-09")).toBe(3);
});
