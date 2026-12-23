import { expect, test } from "vitest";
import { hourHeight, hourRange, nowOffset, placeEvents, slotAt } from "./timeGrid";

const at = (startTime: string, endTime: string) => ({ startTime, endTime });

test("the grid covers only the hours in use, in whole hours", () => {
  expect(hourRange([at("10:30", "12:00")])).toEqual({ from: 10, to: 12 });
  expect(hourRange([at("08:00", "08:50"), at("15:30", "17:05")])).toEqual({ from: 8, to: 18 });
  expect(hourRange([])).toBeNull();
});
test("a long week is more condensed, but always taller than a short one", () => {
  expect(hourHeight(9)).toBeLessThan(hourHeight(2));
  expect(hourHeight(9) * 9).toBeGreaterThan(hourHeight(2) * 2);
  expect(hourHeight(24)).toBeGreaterThanOrEqual(48);
});
test("events that overlap share the width, and others keep all of it", () => {
  const [a, b, c, d] = [at("09:00", "11:00"), at("10:00", "10:30"), at("10:30", "11:30"), at("11:30", "12:00")];
  expect(placeEvents([a, b, c, d])).toEqual([
    { event: a, lane: 0, lanes: 2 },
    { event: b, lane: 1, lanes: 2 },
    { event: c, lane: 1, lanes: 2 },
    { event: d, lane: 0, lanes: 1 },
  ]);
});
test("a click becomes an hour long slot on the half hour", () => {
  expect(slotAt(8, 1.8)).toEqual(at("09:30", "10:30"));
  expect(slotAt(22, 1.9)).toEqual(at("23:30", "23:59"));
});
test("the current time sits at its place, or at the nearest edge", () => {
  const range = { from: 10, to: 12 };
  expect(nowOffset(range, new Date(2026, 0, 5, 10, 45))).toBe(0.75);
  expect(nowOffset(range, new Date(2026, 0, 5, 7))).toBe(0);
  expect(nowOffset(range, new Date(2026, 0, 5, 20))).toBe(2);
});
