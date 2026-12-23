import { expect, test } from "vitest";
import { parseLoose } from "./looseJson";

const read = (text: string) => parseLoose(text).value;

test("plain JSON reads exactly as it should", () => {
  const value = { a: [1, -2.5e3, true, null, "x \"y\" \\ \n é"], b: { c: {}, d: [] }, e: "a, b: {c}" };
  expect(parseLoose(JSON.stringify(value))).toEqual({ value, isCut: false });
  expect(read(JSON.stringify(value, null, 2))).toEqual(value);
});
test("ignores the talk and the code fence around it", () => {
  expect(read('Sure [as asked]! Here is {your} set:\n```json\n{"a": 1}\n```\nEnjoy {it}')).toEqual({ a: 1 });
});
test.each([
  ["extra commas", '{"a": [1, 2,], "b": 3,}', { a: [1, 2], b: 3 }],
  ["comments", '{"a": 1, // one\n /* two */ "b": 2}', { a: 1, b: 2 }],
  ["single quotes and bare names", "{a: 'it''s', 'b': 2}", { a: "it''s", b: 2 }],
  ["curly quotes", "{“a”: “b”}", { a: "b" }],
  ["quotes inside text", '{"a": "the "best" one", "b": "x"}', { a: 'the "best" one', b: "x" }],
  ["quotes before a comma in text", '{"a": "say "hi", then go", "b": 1}', { a: 'say "hi", then go', b: 1 }],
  ["line breaks inside text", '{"a": "one\ntwo"}', { a: "one\ntwo" }],
  ["backslashes that mean nothing", '{"a": "\\alpha"}', { a: "\\alpha" }],
  ["a missing comma", '{"a": 1 "b": 2}', { a: 1, b: 2 }],
  ["a missing bracket", '{"a": [1, 2}', { a: [1, 2] }],
])("forgives %s", (_, text, expected) => {
  expect(read(text)).toEqual(expected);
});
test("keeps what arrived before a cut-off, and says so", () => {
  expect(parseLoose('{"questions": [{"q": "one"}, {"q": "tw')).toEqual({ value: { questions: [{ q: "one" }, { q: "tw" }] }, isCut: true });
});
test("a name cannot reach into the program", () => {
  expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  expect(Object.getPrototypeOf(read('{"__proto__": {"polluted": 1}}'))).toBe(Object.prototype);
});
test("text with no template is an error, and odd input never hangs", () => {
  expect(() => read("I cannot help with that.")).toThrow("No study template");
  for (const text of ['{"', "[[[[", '{"a"', '{"a":', "{a:}", "{'':1}", '{"a":]}']) expect(() => parseLoose(text)).not.toThrow();
});
