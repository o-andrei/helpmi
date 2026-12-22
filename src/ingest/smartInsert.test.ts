import { expect, test } from "vitest";
import { parseSmartItems } from "./smartInsert";

test("reads assignments, events and exams", () => {
  const raw = JSON.stringify({
    items: [
      { type: "assignment", title: "HW 4", due_date: "2026-01-20", due_time: "23:59", course: "BIO 101" },
      { type: "event", title: "Lecture", course: "BIO 101", days: ["Mon", "wed", "Friday", "Mon", "x"], start_time: "10:15", end_time: "11:05", start_date: "2026-01-05", end_date: "2026-03-13" },
      { type: "exam", title: "Midterm", date: "2026-02-11", course: "HIST 210" },
      { type: "party", title: "No" },
      { type: "exam", title: "" },
    ],
  });
  expect(parseSmartItems(raw)).toEqual([
    { type: "assignment", title: "HW 4", course: "BIO 101", date: "2026-01-20", time: "23:59" },
    { type: "event", title: "Lecture", course: "BIO 101", days: [1, 3, 5], startTime: "10:15", endTime: "11:05", startDate: "2026-01-05", endDate: "2026-03-13" },
    { type: "exam", title: "Midterm", course: "HIST 210", date: "2026-02-11" },
  ]);
});
test("missing or impossible details are left blank to fill in", () => {
  expect(parseSmartItems('[{"type":"event","title":"Lab","start_time":"99:00"}]')).toEqual([
    { type: "event", title: "Lab", course: "", days: [], startTime: "", endTime: "", startDate: "", endDate: "" },
  ]);
});
test("an unreadable answer is an error", () => expect(() => parseSmartItems("sorry")).toThrow("could not be read"));
