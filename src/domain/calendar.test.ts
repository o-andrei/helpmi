import { expect, test } from "vitest";
import { monthWeeks, weekOf } from "./calendar";

test("January 2026 starts on a Thursday and has five weeks", () => {
  const weeks = monthWeeks(2026, 0);
  expect(weeks).toHaveLength(5);
  expect(weeks[0]).toEqual([null, null, null, null, "2026-01-01", "2026-01-02", "2026-01-03"]);
  expect(weeks[4][6]).toBe("2026-01-31");
});
test("a month ending midweek is padded to full weeks", () => {
  expect(monthWeeks(2026, 1).flat().filter(Boolean)).toHaveLength(28);
  expect(monthWeeks(2026, 3).every((week) => week.length === 7)).toBe(true);
});
test("a week runs Sunday to Saturday across a month edge", () => {
  expect(weekOf(new Date(2026, 0, 31))).toEqual([
    "2026-01-25", "2026-01-26", "2026-01-27", "2026-01-28", "2026-01-29", "2026-01-30", "2026-01-31",
  ]);
  expect(weekOf(new Date(2026, 1, 1))[0]).toBe("2026-02-01");
});
