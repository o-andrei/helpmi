import { expect, test } from "vitest";
import { likelyPeriod, readTime, splitClock, toClock } from "./timeEntry";

const typed = (text: string, after?: string) => {
  const entry = readTime(text);
  return entry && toClock(entry, entry.period ?? likelyPeriod(entry, after));
};

test.each([
  ["3", "15:00"],
  ["330", "15:30"],
  ["3:30", "15:30"],
  ["3.30", "15:30"],
  ["11:59", "23:59"],
  ["1159", "23:59"],
  ["12", "12:00"],
  ["1230", "12:30"],
  ["12a", "00:00"],
  ["9a", "09:00"],
  ["9 AM", "09:00"],
  ["3:30p.m.", "15:30"],
  ["10:15 am", "10:15"],
  ["15:30", "15:30"],
  ["1530", "15:30"],
  ["09:00", "09:00"],
  ["0:05", "00:05"],
  ["3:", "15:00"],
])("%s means %s", (text, time) => expect(typed(text)).toBe(time));

test.each(["", "x", "25", "3:75", "3:300", "p", "-3", "12345"])("%j is not a time", (text) => expect(readTime(text)).toBeNull());

test("an end time takes the first one after the start", () => {
  expect([typed("10", "09:00"), typed("1", "11:00"), typed("9", "09:00"), typed("5", "15:00"), typed("12", "11:00")]).toEqual(["10:00", "13:00", "21:00", "17:00", "12:00"]);
});
test("a stored time is split for editing", () => {
  expect([splitClock("00:05"), splitClock("12:00"), splitClock("")]).toEqual([{ text: "12:05", period: "AM" }, { text: "12:00", period: "PM" }, { text: "", period: "PM" }]);
});
