import { expect, test } from "vitest";
import { parseSmartItems, parseTemplate, templatePrompt, withNewCourses } from "./smartInsert";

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

test("reads a filled-in template, with courses first and text around it", () => {
  const raw = `Here you go!
\`\`\`json
{"courses": [{"name": "Intro Biology", "code": "BIO 101"}, {"name": ""}],
 "events": [{"title": "Lecture", "course": "BIO 101", "days": ["Mon"], "start_time": "10:15", "end_time": "11:05", "start_date": "2026-09-03", "end_date": null}],
 "assignments": [{"title": "Lab report", "course": "BIO 101", "due_date": "2026-09-20", "due_time": null, "weight": 5}],
 "exams": [{"title": "Midterm", "course": "BIO 101", "date": "2026-10-14"}]}
\`\`\``;
  expect(parseTemplate(raw)).toEqual([
    { type: "course", title: "Intro Biology", course: "BIO 101" },
    { type: "event", title: "Lecture", course: "BIO 101", days: [1], startTime: "10:15", endTime: "11:05", startDate: "2026-09-03", endDate: "" },
    { type: "assignment", title: "Lab report", course: "BIO 101", date: "2026-09-20", time: "", weight: 5 },
    { type: "exam", title: "Midterm", course: "BIO 101", date: "2026-10-14" },
  ]);
});
test("a missing section is fine", () => expect(parseTemplate('{"exams": [{"title": "Final"}]}')).toHaveLength(1));
test.each(["hello", "[1]", '{"something": "else"}'])("%s is not a template", (raw) => {
  expect(() => parseTemplate(raw)).toThrow("not a filled-in template");
});
test("the prompt shows the template the app reads, and an empty one adds nothing", () => {
  const prompt = templatePrompt(["BIO 101"], new Date(2026, 8, 1));
  expect(prompt).toContain("BIO 101");
  expect(prompt).toContain("September 1, 2026");
  expect(parseTemplate(prompt)).toEqual([]);
});

const saved = [{ name: "Intro Biology", code: "BIO 101" }];
const exam = (course: string) => ({ type: "exam" as const, title: "Final", course, date: "" });
test("quick add can name a course on its own", () => {
  expect(parseSmartItems('{"items": [{"type": "course", "name": "World History", "code": "HIST 210"}]}')).toEqual([{ type: "course", title: "World History", course: "HIST 210" }]);
});
test("courses that exist are matched, whatever their case", () => {
  const items = [exam("bio 101"), exam("BIO-101"), exam("intro biology"), exam("")];
  expect(withNewCourses([{ type: "course", title: "INTRO BIOLOGY", course: "" }, ...items], saved)).toEqual(items);
});
test("a missing course is added once, before its items", () => {
  const items = [exam("hist 210"), exam("HIST210: World History"), exam("Pottery")];
  expect(withNewCourses(items, saved)).toEqual([{ type: "course", title: "HIST 210", course: "HIST 210" }, { type: "course", title: "Pottery", course: "" }, ...items]);
});
test("a listed course is not added again, and a repeated one only once", () => {
  const course = { type: "course" as const, title: "World History", course: "HIST 210" };
  expect(withNewCourses([course, { ...course, course: "hist 210" }, exam("Hist 210")], saved)).toEqual([course, exam("Hist 210")]);
});
test("two courses may share a name", () => {
  const course = { type: "course" as const, title: "Intro Biology", course: "BIO 102" };
  expect(withNewCourses([course], saved)).toEqual([course]);
});
