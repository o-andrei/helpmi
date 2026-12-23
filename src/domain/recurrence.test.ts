import { expect, test } from "vitest";
import { occurrencesOn } from "./recurrence";

const lecture = { days: [1, 3, 5], startDate: "2026-03-04", endDate: "2026-03-13", startTime: "10:15" };
const dates = ["2026-03-02", "2026-03-04", "2026-03-06", "2026-03-08", "2026-03-09", "2026-03-10", "2026-03-13", "2026-03-16"];

test("a MWF class falls on its weekdays, within its dates, across a clock change", () => {
  expect(dates.filter((date) => occurrencesOn([lecture], date).length)).toEqual(["2026-03-04", "2026-03-06", "2026-03-09", "2026-03-13"]);
});
test("several on one day sort by start time", () => {
  const early = { ...lecture, startTime: "08:30" };
  expect(occurrencesOn([lecture, early], "2026-03-04")).toEqual([early, lecture]);
});
test("a skipped date is left out, and the rest stay", () => {
  const skipping = { ...lecture, skippedDates: ["2026-03-06"] };
  expect(dates.filter((date) => occurrencesOn([skipping], date).length)).toEqual(["2026-03-04", "2026-03-09", "2026-03-13"]);
});
