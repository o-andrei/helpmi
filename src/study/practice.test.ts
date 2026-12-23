import { expect, test } from "vitest";
import { calc } from "./expr";
import { draw, emptyResponse, grade, isAnswered, matchesText, parseNumber, type Response } from "./grade";
import { readSet } from "./read";
import { nextReview, planFor, type Review, topicScores } from "./schedule";
import type { Question } from "./types";
import { editWritten, findTerms, questionsFromCards, readCards, readWritten, toWritten } from "./write";

const make = (item: object) => readSet({ questions: [{ prompt: "Q", ...item }] }).set.questions[0];
const check = (question: Question, response: Response) => grade(question, draw(question, () => 0).env, response)?.isRight;

test("choices need every right one and no wrong one", () => {
  const q = make({ type: "choice", choices: ["a", "b", "c"], answers: [0, 2] });
  expect([check(q, [2, 0]), check(q, [0]), check(q, [0, 1, 2]), check(q, [])]).toEqual([true, false, false, false]);
});
test("number questions draw new values inside their range, and grade with them", () => {
  const q = make({ type: "number", prompt: "{{m}}", variables: [{ id: "m", min: 0.5, max: 2, step: 0.5 }], answer: "m * 10", tolerance: 0.1 });
  const values = Array.from({ length: 50 }, (_, i) => calc(draw(q, () => i / 50).env, "m"));
  expect(new Set(values)).toEqual(new Set([0.5, 1, 1.5, 2]));
  const { env } = draw(q, () => 0.99);
  expect(grade(q, env, "20.05 N")).toMatchObject({ isRight: true });
  expect(grade(q, env, "21")).toMatchObject({ isRight: false });
});
test.each([["1,200", 1200], ["3/4", 0.75], ["-2.5e3", -2500], ["1.2 × 10^4", 12000], ["9.8 m/s", 9.8], ["−3", -3], [".5", 0.5]])("reads %s as a number", (text, value) => {
  expect(parseNumber(text)).toBeCloseTo(value);
});
test("a number nobody typed is never right", () => {
  const zero = make({ type: "number", answer: "0" });
  expect([check(zero, ""), check(zero, "abc"), check(zero, "0")]).toEqual([false, false, true]);
});
test("typed words forgive case, accents, articles and one slip in long words, but not another word", () => {
  expect(matchesText(" The Mitochondria. ", ["mitochondria"])).toBe(true);
  expect(matchesText("mitocondria", ["mitochondria"])).toBe(true);
  expect(matchesText("cafe", ["Café"])).toBe(true);
  expect(matchesText("mitosis", ["meiosis"])).toBe(false);
  expect(matchesText("cat", ["cap"])).toBe(false);
  expect(matchesText("century 18", ["century 19"])).toBe(false);
  expect(matchesText("", ["a"])).toBe(false);
});
test("blanks, order, pairs and groups are graded part by part", () => {
  const blanks = make({ type: "blanks", prompt: "[[nucleus]] holds [[DNA|genes]]" });
  expect(grade(blanks, draw(blanks).env, ["nucleus", "rna"])).toEqual({ isRight: false, parts: [true, false] });
  expect(check(blanks, ["Nucleus", "genes"])).toBe(true);
  const order = make({ type: "order", items: ["a", "b", "a"] });
  expect(check(order, [2, 1, 0])).toBe(true);
  expect(check(order, [0, 2, 1])).toBe(false);
  const match = make({ type: "match", pairs: [["x", "same"], ["y", "same"], ["z", "other"]] });
  expect(check(match, [1, 0, 2])).toBe(true);
  expect(check(match, [0, 1, null])).toBe(false);
  const sort = make({ type: "sort", groups: ["A", "B"], items: [{ text: "x", group: "B" }] });
  expect([check(sort, [1]), check(sort, [0])]).toEqual([true, false]);
  expect(check(make({ type: "open", model: "m" }), "x")).toBeUndefined();
});
test("a question to order never starts out solved, and an empty answer is not an answer", () => {
  const order = make({ type: "order", items: ["a", "b", "c"] });
  for (let i = 0; i < 20; i++) expect(draw(order, () => i / 20).order).not.toEqual([0, 1, 2]);
  const match = make({ type: "match", pairs: [["a", "1"], ["b", "2"]] });
  expect(isAnswered(match, emptyResponse(match))).toBe(false);
  expect(isAnswered(match, [1, 0])).toBe(true);
  expect([isAnswered(order, [0, 1]), isAnswered(order, [2, 0, 1])]).toEqual([false, true]);
});
test("True and False, and all of the above, stay in place", () => {
  const shown = (choices: string[]) => draw(make({ type: "choice", choices, answers: [0] }), () => 0).order;
  expect(shown(["True", "False"])).toEqual([0, 1]);
  expect(shown(["a", "b", "All of the above"])).toEqual([0, 1, 2]);
  expect(shown(["a", "b", "c"])).not.toEqual([0, 1, 2]);
});

const at = (day: number, hour = 12) => new Date(2026, 0, day, hour);
const reviewed = (id: string, grades: Parameters<typeof nextReview>[1][], days: number[]): [string, Review] => {
  let next: ReturnType<typeof nextReview> | null = null;
  grades.forEach((g, i) => {
    next = nextReview(next?.state ?? null, g, at(days[i]));
    // It is stored as JSON in between.
    next = JSON.parse(JSON.stringify(next)) as ReturnType<typeof nextReview>;
  });
  const { due, state } = next as unknown as ReturnType<typeof nextReview>;
  return [id, { examId: "e", itemId: id, due, state, right: grades.filter((g) => g !== "again").length, wrong: grades.filter((g) => g === "again").length }];
};
test("knowing something better pushes it further away", () => {
  const due = (...grades: Parameters<typeof nextReview>[1][]) => Date.parse(reviewed("a", grades, [1, 3, 8])[1].due);
  expect(due("again")).toBeLessThan(due("good"));
  expect(due("good")).toBeLessThan(due("easy"));
  expect(due("good", "good", "good")).toBeGreaterThan(due("good", "good"));
  expect(due("again")).toBeGreaterThan(at(1).getTime());
});
test("the plan spreads new items over the days left and brings back what is due", () => {
  const items = Array.from({ length: 10 }, (_, i) => ({ id: `q${i}` }));
  const none = new Map<string, Review>();
  expect(planFor(items, none, "2026-01-10", at(5))).toMatchObject({ due: [], fresh: { length: 2 }, daysLeft: 5 });
  expect(planFor(items, none, "2026-01-05", at(5)).fresh).toHaveLength(10);
  expect(planFor(items, none, "2026-01-01", at(5))).toMatchObject({ daysLeft: null, fresh: { length: 10 } });
  // Two done today is today's share.
  const today = new Map([reviewed("q0", ["good"], [5]), reviewed("q1", ["again"], [5])]);
  expect(planFor(items, today, "2026-01-10", at(5, 18))).toMatchObject({ due: [], fresh: [] });
  expect(planFor(items, today, "2026-01-10", at(6)).due).toEqual([{ id: "q1" }]);
  // Right before the exam everything comes back.
  expect(planFor(items, today, "2026-01-10", at(9)).due).toHaveLength(2);
});
test("topics are ranked weakest first, and unseen ones last", () => {
  const questions = [{ id: "a", topic: "Cells" }, { id: "b", topic: "cells" }, { id: "c", topic: "DNA" }, { id: "d", topic: "" }];
  const reviews = new Map([reviewed("a", ["good"], [1]), reviewed("c", ["again", "good"], [1, 2])]);
  expect(topicScores(questions, reviews)).toEqual([
    { topic: "DNA", right: 1, total: 2, unseen: 0 },
    { topic: "Cells", right: 1, total: 1, unseen: 1 },
    { topic: "No topic", right: 0, total: 0, unseen: 1 },
  ]);
});

test("questions can be typed in a few keystrokes", () => {
  const { set, problems } = readWritten(`# Cells
Which one makes ATP?
* Mitochondria
- Nucleus
- Wall
? Think energy
! It runs respiration

Which are organelles?
* Nucleus
* Vacuole
- Water

Force on 2 kg?
= 19.6 ± 0.1 N

Division of body cells
= mitosis | mitotic division

The [[nucleus]] stores DNA

Order the phases
> Prophase
> Metaphase

Match them
cell :: unit of life
gene :: unit of heredity

# DNA
Why is it a helix?
~ Base pairs stack`);
  expect(problems).toEqual([]);
  expect(set.questions).toMatchObject([
    { type: "choice", topic: "Cells", prompt: "Which one makes ATP?", answers: [0], hints: ["Think energy"], explanation: "It runs respiration" },
    { type: "choice", answers: [0, 1] },
    { type: "number", answer: "19.6", tolerance: 0.1, unit: "N" },
    { type: "text", accept: ["mitosis", "mitotic division"] },
    { type: "blanks" },
    { type: "order", items: ["Prophase", "Metaphase"] },
    { type: "match", pairs: [["cell", "unit of life"], ["gene", "unit of heredity"]] },
    { type: "open", topic: "DNA", model: "Base pairs stack" },
  ]);
});
test("problems with changing numbers, and items to sort, can be typed too", () => {
  const { set, problems } = readWritten("Weight of {{m}} kg?\n@ m = 2 to 12 step 0.5\n= m * 9.8 ± 0.1 [N]\n\nPlant or animal?\nCell wall => Plant\nFur => Animal\nRoots => Plant");
  expect(problems).toEqual([]);
  expect(set.questions).toMatchObject([
    { type: "number", variables: [{ id: "m", min: 2, max: 12, step: 0.5 }], answer: "m * 9.8", tolerance: 0.1, unit: "N" },
    { type: "sort", groups: ["Plant", "Animal"], items: [{ group: 0 }, { group: 1 }, { group: 0 }] },
  ]);
});
test("every kind of question can be turned into text to edit, and back", () => {
  const base = { topic: "Cells", prompt: "One\nTwo", hints: ["h1", "h2"], explanation: "Because" };
  const kinds = [
    { type: "choice", choices: ["a", "b", "c"], answers: [0, 2] },
    { type: "number", variables: [{ id: "m", min: 1, max: 9, step: 2 }], answer: "m / 2", tolerance: 0.5, unit: "m/s", solution: ["Halve it"], difficulty: 3 },
    { type: "number", answer: "4" },
    { type: "text", accept: ["x", "y z"] },
    { type: "blanks", prompt: "A [[b|c]] d" },
    { type: "order", items: ["p", "q"] },
    { type: "match", pairs: [["a", "1"], ["b", "2"]] },
    { type: "sort", groups: ["A", "B"], items: [{ text: "x", group: "B" }, { text: "y", group: "A" }] },
    { type: "open", model: "Long answer" },
  ];
  for (const kind of kinds) {
    const question = make({ ...base, ...kind });
    expect(editWritten(question, toWritten(question))).toEqual(question);
  }
  const edited = editWritten(make({ ...base, ...kinds[0] }), "# DNA\nNew?\n* z\n- a");
  expect(edited).toMatchObject({ id: make({ ...base, ...kinds[0] }).id, topic: "DNA", choices: ["z", "a"] });
  expect(() => editWritten(make({ ...base, ...kinds[0] }), "New?\n- z\n- a")).toThrow("no right choice is marked");
});
test("a pasted practice exam reads with its answers inline or in a key at the end", () => {
  const inline = readWritten("1. First one?\nA) x\nB) y\nAnswer: B\n2. Second one?\na. x\nb. y\nAnswer: a");
  expect(inline.set.questions).toMatchObject([{ prompt: "First one?", answers: [1] }, { prompt: "Second one?", answers: [0] }]);
  const { set, problems } = readWritten("1. First one\ngoes on?\n\nA. x\nB. y\n\n2. Second?\nA. p\nB. q\n\n3. Third?\nA. p\nB. q\n\nAnswer Key\n1. B 2. A");
  expect(set.questions).toMatchObject([{ prompt: "First one\ngoes on?", answers: [1] }, { prompt: "Second?", answers: [0] }]);
  expect(problems).toEqual(["Question 3: no right choice is marked"]);
});
test("cards come from two columns, an Anki export or lines of terms", () => {
  const fronts = (text: string) => readCards(text).set.flashcards.map((c) => [c.front, c.back]);
  expect(fronts("cell\tunit of life\nDNA\tgenes")).toEqual([["cell", "unit of life"], ["DNA", "genes"]]);
  expect(fronts('#separator:tab\n#html:true\n<b>cell</b>\t"a ""unit"" &amp; more"\ttag')).toEqual([["cell", 'a "unit" & more']]);
  expect(fronts("cell - unit of life\nDNA: genes")).toEqual([["cell", "unit of life"], ["DNA", "genes"]]);
  expect(readCards("cell\tunit\nlonely").problems).toEqual([expect.stringMatching(/^Line 2/)]);
});
test("terms are found in notes by how they are written, and ordinary lines are left alone", () => {
  const notes = `Lecture 4\n• Osmosis: movement of water across a membrane\nNote: read chapter 3 before class\nThe nucleus is the control center\nof the cell. It is a very large part.\nDiffusion – spreading of particles from high to low\nThis is the end of the page.\nTime: 10:15`;
  expect(findTerms(notes)).toEqual([
    { front: "Osmosis", back: "Movement of water across a membrane" },
    { front: "Diffusion", back: "Spreading of particles from high to low" },
    { front: "Nucleus", back: "The control center of the cell." },
  ]);
});
test("cards become practice questions with wrong answers from the other cards", () => {
  const cards = ["Osmosis", "Diffusion", "Nucleus", "Ribosome", "Membrane"].map((front) => ({ front, back: `The meaning of ${front.length} ${front[0]}` }));
  const questions = questionsFromCards(cards);
  expect(questions.map((q) => q.type)).toEqual(["choice", "choice", "text", "choice", "choice", "match"]);
  for (const q of questions) if (q.type === "choice") expect(new Set(q.choices).size).toBe(4);
  expect(questions[1]).toMatchObject({ prompt: "Which term fits?\nThe meaning of 9 D", answers: [1], choices: expect.arrayContaining(["Diffusion"]) });
  expect(questionsFromCards(cards)).toEqual(questions);
  expect(questionsFromCards([{ front: "What is DNA?", back: "Genetic material" }])).toMatchObject([{ type: "text", prompt: "What is DNA?", accept: ["Genetic material"] }]);
});
