import { expect, test } from "vitest";
import { buildStudyPrompt, parseStudySet } from "./studySet";

const good = {
  flashcards: [{ front: "mitosis?", back: "How a cell divides" }],
  notes: [{ heading: "Memory", points: ["Cells copy their DNA first"] }],
  questions: [{ question: "2+2?", choices: ["3", "4"], answer: 1, explanation: "Math" }],
  concept_map: { nodes: [{ id: "a", label: "Nucleus", detail: "d" }, { id: "b", label: "Membrane", detail: "" }], links: [{ from: "a", to: "b", label: "differs from" }] },
  walkthrough: { title: "Trace it", steps: [{ id: "1", text: "Start", options: [{ label: "Go", feedback: "Right", next: "2" }] }, { id: "2", text: "End", options: [] }] },
};
const parse = (patch: object) => parseStudySet(JSON.stringify({ ...good, ...patch }));

test("reads a complete set", () => {
  expect(parse({})).toEqual({ flashcards: good.flashcards, notes: good.notes, questions: good.questions, conceptMap: good.concept_map, walkthrough: good.walkthrough });
});
test("drops broken cards and questions, keeping the good ones", () => {
  const q = good.questions[0];
  expect(parse({ flashcards: [...good.flashcards, { front: "x" }, 3] }).flashcards).toEqual(good.flashcards);
  expect(parse({ questions: [{ ...q, answer: 5 }, { ...q, answer: "1" }, { ...q, choices: ["only"] }, q] }).questions).toEqual([q]);
});
test("drops links to missing concepts, and unusable tools", () => {
  const links = [...good.concept_map.links, { from: "a", to: "zzz", label: "" }];
  expect(parse({ concept_map: { ...good.concept_map, links } }).conceptMap?.links).toHaveLength(1);
  expect(parse({ concept_map: undefined, walkthrough: { title: "x", steps: [] } })).toMatchObject({ conceptMap: null, walkthrough: null });
});
test("a walkthrough option to a missing step ends the walkthrough", () => {
  const steps = [{ id: "1", text: "Start", options: [{ label: "Go", feedback: "", next: "nope" }] }];
  expect(parse({ walkthrough: { title: "t", steps } }).walkthrough?.steps[0].options[0].next).toBeNull();
});
test("a set with nothing usable is an error", () => {
  expect(() => parse({ flashcards: [], notes: [], questions: [] })).toThrow("could not be read");
});

const lecture = { bucket: "lecture" as const, name: "l.pdf", text: "LECTURE TEXT" };
const practice = { bucket: "practice" as const, name: "p.pdf", text: "PRACTICE TEXT" };
test("the prompt uses each kind of material for its purpose", () => {
  const both = buildStudyPrompt("Midterm", [lecture, practice]);
  expect(both.text).toContain("LECTURE TEXT");
  expect(both.text).toContain("PRACTICE TEXT");
  expect(both.system).toContain("Match the style and difficulty of the practice exams");
  expect(buildStudyPrompt("Midterm", [lecture]).system).not.toContain("practice exams");
});
test("no material, or far too much, is refused before sending", () => {
  expect(() => buildStudyPrompt("Midterm", [])).toThrow("Add some material");
  expect(() => buildStudyPrompt("Midterm", [{ ...lecture, text: "x".repeat(500_001) }])).toThrow("too much");
});
