import { expect, test } from "vitest";
import { extractJson, parseAiAssignments } from "./aiJson";

const item = '{"title":"HW 4","due_date":"2026-01-20","due_time":"23:59","course":"BIO 101","weight":15}';
const hw4 = { externalId: null, title: "HW 4", description: "", dueAt: "2026-01-21T07:59:00Z", courseHint: "BIO 101", weight: 15 };

test("reads a bare array", () => expect(parseAiAssignments(`[${item}]`)).toEqual([hw4]));
test("reads fenced JSON with prose around it", () => {
  expect(parseAiAssignments(`Sure! [see below]\n\`\`\`json\n[${item}]\n\`\`\`\nHope that helps {really}.`)).toEqual([hw4]);
});
test("reads an array inside an object", () => expect(parseAiAssignments(`{"assignments":[${item}]}`)).toEqual([hw4]));
test("brackets and quotes inside strings do not end the JSON", () => {
  expect(extractJson('x {"a":"} ] \\" {"} y')).toEqual({ a: '} ] " {' });
});
test("an empty array means nothing was found", () => expect(parseAiAssignments("[]")).toEqual([]));
test.each(["2026-02-30", "2026-13-01", "next Friday", "", null, 20260120])("an impossible date %j is left blank", (due_date) => {
  expect(parseAiAssignments(JSON.stringify([{ title: "A", due_date }]))[0].dueAt).toBeNull();
});
test.each(["25:00", "in class", null])("an impossible time %j keeps just the date", (due_time) => {
  expect(parseAiAssignments(JSON.stringify([{ title: "A", due_date: "2026-01-20", due_time }]))[0].dueAt).toBe("2026-01-20");
});
test("weights can be text, and nonsense is dropped", () => {
  const weights = ["15%", 7.5, "lots", -3, 400].map((weight) => ({ title: "A", weight }));
  expect(parseAiAssignments(JSON.stringify(weights)).map((d) => d.weight)).toEqual([15, 7.5, null, null, null]);
});
test("entries without a title are skipped", () => {
  expect(parseAiAssignments('[{"title":" "},{"due_date":"2026-01-20"},"HW",null,{"title":"Real"}]').map((d) => d.title)).toEqual(["Real"]);
});
test.each(["I could not find any.", '{"error":"no"}', '[{"title":"cut o'])("rejects %j", (raw) => {
  expect(() => parseAiAssignments(raw)).toThrow("could not be read");
});
