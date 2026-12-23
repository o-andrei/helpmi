import { expect, test } from "vitest";
import { givenAnswer, grade } from "./grade";
import { layOut } from "./mapLayout";
import { ask, canAsk, DEFAULT_SETTINGS, matching, pickFor } from "./mockTest";
import { readSet } from "./read";
import type { Review } from "./schedule";
import type { Question } from "./types";

const read = (...items: object[]) => readSet({ questions: items.map((item) => ({ prompt: "What makes ATP?", topic: "Cells", ...item })) }).set.questions;
const one = (item: object) => read(item)[0];
const choice = (patch: object = {}) => one({ type: "choice", choices: ["Nucleus", "Mitochondria"], answers: [1], explanation: "Why", ...patch });
const typed = (q: Question) => ask(q, "typed", []).question;

test("a choice with a short answer can be typed, and stays the same question", () => {
  const q = choice({ typed: ["mitochondrion"] });
  expect(typed(q)).toMatchObject({ id: q.id, type: "text", accept: ["Mitochondria", "mitochondrion"], explanation: "Why" });
  expect(typed(choice({ choices: ["9.8 m/s", "3"], answers: [0] }))).toMatchObject({ type: "number", answer: "9.8", unit: "m/s" });
  expect(typed(choice({ choices: ["1,200", "3"], answers: [0] }))).toMatchObject({ type: "number", answer: "1200", unit: "" });
});
test.each([
  ["several answers", { answers: [0, 1] }],
  ["a prompt about its choices", { prompt: "Which of the following makes ATP?" }],
  ["a long answer", { choices: ["No", "It runs cellular respiration in the folds"] }],
  ["true or false", { choices: ["True", "False"], answers: [0] }],
  ["all of the above", { choices: ["A", "All of the above"] }],
])("a choice with %s stays a choice", (_, patch) => {
  expect(typed(choice(patch)).type).toBe("choice");
  expect(canAsk(choice(patch), "typed", [])).toBe(false);
});

test("a number becomes choices with the values that were drawn", () => {
  const q = one({ type: "number", prompt: "{{m}} kg?", variables: [{ id: "m", min: 2, max: 9 }], answer: "m * 10", unit: "N", wrong: ["m / 10", "m + 10", "ghost * 2"] });
  for (let i = 0; i < 30; i++) {
    const { question, drawing } = ask(q, "choice", []);
    const m = Number(drawing.env.scope.get("m"));
    expect(question).toMatchObject({ id: q.id, type: "choice", answers: [0] });
    const { choices } = question as Extract<Question, { type: "choice" }>;
    expect(choices[0]).toBe(`${m * 10} N`);
    expect(choices).toContain(`${m + 10} N`);
    expect(new Set(choices).size).toBe(4);
    expect([...drawing.order].sort()).toEqual([0, 1, 2, 3]);
    expect(grade(question, drawing.env, [0])?.isRight).toBe(true);
  }
  expect((ask(one({ type: "number", answer: "0" }), "choice", []).question as Extract<Question, { type: "choice" }>).choices.length).toBeGreaterThan(1);
});
test("words become choices from usual mistakes, then from the same topic", () => {
  const pool = read({ type: "text", accept: ["Osmosis"] }, { type: "text", accept: ["Diffusion"] }, { type: "blanks", prompt: "[[Mitosis|cell division]] splits" }, { type: "text", accept: ["Rome"], topic: "History" });
  expect(ask(pool[0], "choice", pool).question).toMatchObject({ type: "choice", choices: ["Osmosis", "Diffusion", "Mitosis"] });
  expect(ask(pool[2], "choice", pool).question).toMatchObject({ type: "choice", prompt: "____ splits", choices: ["Mitosis", "Osmosis", "Diffusion"] });
  expect(canAsk(pool[3], "choice", pool)).toBe(false);
  expect(ask(pool[3], "choice", pool).question.type).toBe("text");
});

test("a test is drawn from what was left switched on", () => {
  const all = read({ type: "text", accept: ["a"] }, { type: "text", accept: ["b"], difficulty: 3 }, { type: "open", model: "c", topic: "" });
  const reviews = new Map([[all[0].id, { wrong: 1 } as Review]]);
  const pool = (patch: Partial<typeof DEFAULT_SETTINGS>, without = {}) => matching(all, reviews, { ...DEFAULT_SETTINGS, ...patch, without: { ...DEFAULT_SETTINGS.without, ...without } });
  expect(pool({})).toHaveLength(3);
  expect(pool({ from: "missed" })).toEqual([all[0]]);
  expect(pool({ from: "new" })).toEqual([all[1], all[2]]);
  expect(pool({}, { types: ["open"], levels: [3] })).toEqual([all[0]]);
  expect(pool({}, { topics: ["No topic", "cells"] })).toEqual([]);
});
test("a short test still covers every topic, in the order asked for", () => {
  const all = read(...Array.from({ length: 12 }, (_, i) => ({ type: "text", accept: [`w${i}`], topic: i < 10 ? "Big" : `Small ${i}`, difficulty: (i % 3) + 1 })));
  for (let i = 0; i < 20; i++) expect(new Set(pickFor(all, 3, "mixed").map((q) => q.topic)).size).toBe(3);
  expect(pickFor(all, 12, "easy").map((q) => q.difficulty)).toEqual([1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3]);
  expect(pickFor(all, 99, "topic").map((q) => q.topic).slice(-2)).toEqual(["Small 10", "Small 11"]);
});
test("a given answer reads as words", () => {
  expect(givenAnswer(choice(), [0])).toBe("Nucleus");
  expect(givenAnswer(choice(), [])).toBe("");
  expect(givenAnswer(one({ type: "match", pairs: [["a", "1"], ["b", "2"]] }), [1, null])).toBe("a: 2; b: –");
});

const map = (nodes: object[], links: object[] = []) => readSet({ nodes, links }).set.conceptMap ?? { nodes: [], links: [] };
test("a map puts its branches around the main idea without overlaps", () => {
  const nodes = [{ id: "m", label: "Main" }, ...Array.from({ length: 40 }, (_, i) => ({ id: `n${i}`, label: `N${i}`, group: `G${i % 5}` }))];
  const { center, branches, height } = layOut(map(nodes));
  expect(center?.label).toBe("Main");
  expect(branches).toHaveLength(5);
  expect(branches.flatMap((b) => b.ideas)).toHaveLength(40);
  for (const side of ["left", "right"]) {
    const column = branches.filter((b) => b.side === side).sort((a, b) => a.top - b.top);
    column.forEach((b, i) => {
      expect(b.top).toBeGreaterThanOrEqual(i ? column[i - 1].top + column[i - 1].height : 0);
      expect(b.top + b.height).toBeLessThanOrEqual(height);
    });
  }
});
test("a map without branches is laid out by its links", () => {
  const { center, branches } = layOut(map([..."abcde"].map((id) => ({ id, label: id })), [{ from: "a", to: "b" }, { from: "b", to: "c" }, { from: "d", to: "c" }, { from: "b", to: "d" }]));
  expect(center?.id).toBe("b");
  expect(branches.map((b) => b.ideas.map((i) => i.idea.id).join(""))).toEqual(["a", "c", "d", "e"]);
  expect(layOut({ nodes: [], links: [] }).center).toBeNull();
});
