import { expect, test } from "vitest";
import { parseLoose } from "./looseJson";
import { buildPrompt, copiedPrompt, LESSON_EXAMPLE } from "./prompts";
import { mergeSets, readSet } from "./read";
import { EMPTY_SET, type Question } from "./types";

const base = { prompt: "Q?", topic: "Cells" };
const one = (item: object) => readSet({ questions: [{ ...base, ...item }] });
const question = (item: object) => one(item).set.questions[0];
const lesson = (patch: object) => readSet({ kind: "lesson", title: "T", variables: [{ id: "x1", min: 0, max: 5 }], sections: [{ title: "S", blocks: [{ type: "text", text: "Hi" }] }], ...patch });
const blocks = (...list: object[]) => lesson({ sections: [{ title: "S", blocks: list }] });

test.each<[string, object, object]>([
  ["choice by position", { type: "choice", choices: ["a", "b"], answers: [1] }, { type: "choice", answers: [1] }],
  ["choice by letter", { type: "multiple-choice", options: ["x", "y"], answer: "B" }, { type: "choice", answers: [1] }],
  ["choice by its text", { type: "mcq", choices: ["Red", "Blue"], correct: "blue" }, { answers: [1] }],
  ["several answers", { type: "multi_select", choices: ["a", "b", "c"], answers: [2, 0, 2] }, { answers: [0, 2] }],
  ["true or false", { type: "true_false", answer: false }, { type: "choice", choices: ["True", "False"], answers: [1] }],
  ["the format of older versions", { type: undefined, question: "Old?", choices: ["3", "4"], answer: 1 }, { type: "choice", answers: [1] }],
  ["numbers with variables", { type: "number", prompt: "{{m}} kg?", variables: [{ id: "m", min: 1, max: 5 }], answer: "m * 2" }, { answer: "m * 2", tolerance: null }],
  ["a plain number", { type: "number", answer: 42, tolerance: 0.5, unit: "J" }, { answer: "42", tolerance: 0.5, unit: "J", variables: [] }],
  ["short text", { type: "short_answer", accept: "mitosis" }, { type: "text", accept: ["mitosis"] }],
  ["blanks", { type: "cloze", prompt: "The [[cell]]" }, { type: "blanks" }],
  ["order", { type: "order", items: ["a", "b"] }, { items: ["a", "b"] }],
  ["pairs in either form", { type: "match", pairs: [["a", "1"], { left: "b", right: "2" }] }, { pairs: [["a", "1"], ["b", "2"]] }],
  ["groups by name", { type: "sort", groups: ["A", "B"], items: [{ text: "x", group: "b" }] }, { items: [{ text: "x", group: 1 }] }],
  ["open answers", { type: "essay", model: "Because", points: ["One"] }, { type: "open", model: "Because", points: ["One"] }],
])("reads %s", (_, item, expected) => {
  expect(one(item).problems).toEqual([]);
  expect(question(item)).toMatchObject(expected);
});
test.each<[string, object]>([
  ["no right answer", { type: "choice", choices: ["a", "b"], answers: [2] }],
  ["one choice", { type: "choice", choices: ["a"], answers: [0] }],
  ["an unknown name in the answer", { type: "number", answer: "m * 2" }],
  ["an unknown name in the text", { type: "number", prompt: "{{q}}", answer: "2" }],
  ["no blank", { type: "blanks" }],
  ["an item without a group", { type: "sort", groups: ["A", "B"], items: [{ text: "x", group: "C" }] }],
  ["an unknown type", { type: "crossword" }],
  ["no question", { type: "choice", prompt: "", choices: ["a", "b"], answers: [0] }],
])("reports a question with %s, and keeps the others", (_, item) => {
  const { set, problems } = readSet({ questions: [{ ...base, type: "text", accept: ["ok"] }, { ...base, ...item }] });
  expect(set.questions).toHaveLength(1);
  expect(problems).toEqual([expect.stringMatching(/^Question 2: /)]);
});
test("a broken picture does not cost the question", () => {
  const item = { type: "text", accept: ["a"] };
  expect(question({ ...item, figure: { type: "plot", curves: [{ y: "oops" }] } }).figure).toBeNull();
  expect(question({ ...item, figure: { type: "bars", items: [{ label: "a", value: 3 }] } }).figure).toMatchObject({ type: "bars", items: [{ value: "3" }] });
});

test("the prompt's own example works completely", () => {
  const { set, problems } = readSet(parseLoose(LESSON_EXAMPLE).value);
  expect(problems).toEqual([]);
  expect(set.lessons).toMatchObject([{ title: "Why cells stay small", variables: [{ kind: "slider", canPlay: true }, { kind: "choice" }, { kind: "toggle", value: 0 }] }]);
  expect(set.lessons[0].sections[0].blocks).toHaveLength(4);
  expect(set.lessons[0].sections[1].blocks.map((b) => b.type)).toEqual(["plot", "steps", "question"]);
});
test("a broken block, shape or formula is reported by name while the rest works", () => {
  const { set, problems } = blocks(
    { type: "text", text: "Fine" },
    { type: "readout", items: [{ label: "", value: "{{ghost}}" }] },
    { type: "diagram", shapes: [{ kind: "circle", x: 1, y: 1, r: "x1" }, { kind: "blob" }] },
  );
  expect(set.lessons[0].sections[0].blocks).toMatchObject([{ type: "text" }, { type: "diagram", shapes: [{ kind: "circle" }] }]);
  expect(problems).toEqual([expect.stringContaining('"ghost" is not defined'), expect.stringContaining('"blob" is not a shape')]);
  expect(lesson({ formulas: { a: "b", b: "a", ok: "x1 * 2" } }).set.lessons[0].formulas).toEqual([{ id: "ok", formula: "x1 * 2" }]);
});
test("steps can only change the lesson's own variables", () => {
  const { set } = blocks({ type: "steps", steps: [{ text: "Go", set: { x1: 3, other: 1, constructor: 2 } }] });
  expect(set.lessons[0].sections[0].blocks[0]).toMatchObject({ steps: [{ set: { x1: 3 } }] });
});
test("a walkthrough from an older version becomes a lesson", () => {
  const steps = [{ id: "1", text: "Start", options: [{ label: "Go", feedback: "Yes", next: "nope" }] }];
  expect(readSet({ walkthrough: { title: "Trace", steps } }).set.lessons).toMatchObject([
    { title: "Trace", sections: [{ blocks: [{ type: "scenario", steps: [{ options: [{ next: null }] }] }] }] },
  ]);
});

const full = () =>
  readSet({
    ...(parseLoose(LESSON_EXAMPLE).value as object),
    lessons: [parseLoose(LESSON_EXAMPLE).value],
    questions: [
      { ...base, type: "number", prompt: "{{m}}", variables: [{ id: "m", min: 1, max: 2 }], answer: "m", figure: { type: "diagram", shapes: [{ kind: "arrow", x1: 0, y1: 0, x2: "m", y2: 1 }] } },
      { ...base, type: "sort", groups: ["A", "B"], items: [{ text: "x", group: "B" }] },
      { ...base, type: "match", pairs: [["a", "1"], ["b", "2"]] },
    ],
    flashcards: [{ term: "a", definition: "b" }],
    notes: [{ heading: "h", points: ["p"] }],
    concept_map: { nodes: [{ id: "a", label: "Cell" }, { id: "b", label: "Wall" }], links: [{ from: "a", to: "b", label: "has" }, { from: "a", to: "z" }] },
  }).set;
test("a saved set reads back exactly the same", () => {
  const set = full();
  expect(set.questions).toHaveLength(3);
  expect(readSet(JSON.parse(JSON.stringify(set)), { isStored: true })).toEqual({ set, problems: [] });
});
test("adding the same answer twice changes nothing, and another adds to it", () => {
  const set = full();
  expect(mergeSets(set, full())).toEqual(set);
  const other = readSet({ questions: [{ ...base, type: "text", accept: ["z"] }], concept_map: { nodes: [{ id: "a", label: "Root" }, { id: "b", label: "cell" }], links: [{ from: "a", to: "b", label: "is" }] } }).set;
  const both = mergeSets(set, other);
  expect(both.questions).toHaveLength(4);
  expect(both.conceptMap?.nodes.map((n) => n.label)).toEqual(["Cell", "Wall", "Root"]);
  expect(both.conceptMap?.links).toHaveLength(2);
  expect(mergeSets(EMPTY_SET, set)).toEqual(set);
});
test("ids an AI made up are replaced, so two answers cannot collide", () => {
  const ids = ["a", "b"].map((accept) => (question({ id: "q1", type: "text", accept }) as Question).id);
  expect(new Set(ids).size).toBe(2);
  expect(ids).not.toContain("q1");
});
test("nonsense reads as an empty set", () => {
  for (const value of [null, 3, "x", [], {}, { questions: "x", lessons: 3, conceptMap: [] }]) expect(readSet(value).set).toEqual(EMPTY_SET);
});

test("prompts carry the material, and stay copyable when it is long", () => {
  const lecture = { bucket: "lecture" as const, name: "l.pdf", text: "LECTURE TEXT" };
  const exam = { bucket: "practice" as const, name: "p.pdf", text: "PRACTICE TEXT" };
  expect(buildPrompt("practice", "Midterm", [lecture, exam]).text).toContain("PRACTICE TEXT");
  expect(buildPrompt("lesson", "Midterm", [lecture, exam]).system).toContain("Match the style and difficulty");
  expect(buildPrompt("practice", "Midterm", [lecture]).system).not.toContain("Match the style and difficulty");
  expect(copiedPrompt("practice", "Midterm", [lecture])).toMatchObject({ hasMaterial: true, text: expect.stringContaining("LECTURE TEXT") });
  expect(copiedPrompt("lesson", "Midterm", [{ ...lecture, text: "x".repeat(40_000) }])).toMatchObject({ hasMaterial: false, text: expect.stringContaining("attached") });
  expect(() => buildPrompt("practice", "Midterm", [])).toThrow("Add some material");
  expect(() => buildPrompt("practice", "Midterm", [{ ...lecture, text: "x".repeat(500_001) }])).toThrow("too much");
});
