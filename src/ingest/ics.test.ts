// @vitest-environment node
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { IcsParseError, parseCanvasIcs } from "./ics";

const drafts = parseCanvasIcs(readFileSync("src/ingest/fixtures/canvas.ics", "utf8"));

test("reads an all-day assignment, splitting off the course", () => {
  expect(drafts[0]).toEqual({
    externalId: "event-assignment-1001",
    title: "Homework 3: Cell Structure",
    description: "Read chapter 4, then submit.\nLate work loses 10% per day. This line is folded.",
    dueAt: "2026-01-06",
    courseHint: "BIO 101 A Term 1: Intro Biology",
    weight: null,
  });
});
test("keeps UTC times", () => expect(drafts[1].dueAt).toBe("2026-01-10T01:00:00Z"));
test("converts a named time zone, including summer time, without a VTIMEZONE", () => {
  expect(drafts[2].dueAt).toBe("2026-07-09T16:00:00Z");
});
test("only a bracket at the end is a course", () => {
  expect(drafts[2]).toMatchObject({ title: "Reading [part 1] response", courseHint: null });
});
test("an event without a date is kept undated", () => {
  expect(drafts[3]).toMatchObject({ title: "Ungraded survey", dueAt: null });
});
test("calendar events that are not assignments are skipped", () => expect(drafts).toHaveLength(4));
test("an empty calendar gives no drafts", () => {
  expect(parseCanvasIcs("BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n")).toEqual([]);
});
test.each(["<!DOCTYPE html><html>Log in</html>", "", "BEGIN:VCALENDAR\nBEGIN:VEVENT"])("rejects %j", (text) => {
  expect(() => parseCanvasIcs(text)).toThrow(IcsParseError);
});
