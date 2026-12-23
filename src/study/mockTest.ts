import { calcNumber, fill } from "./expr";
import { blanksOf, draw, type Drawing, matchesText, shuffled } from "./grade";
import { BLANK } from "./read";
import type { Review } from "./schedule";
import type { Question, QuestionOf, QuestionType } from "./types";

/** How questions are asked. One that cannot be asked that way stays as it was written. */
export type Style = "written" | "choice" | "typed";
export interface TestSettings {
  /** Null for as many as there are, up to 20. */
  count: number | null;
  /** Null for no clock. */
  minutes: number | null;
  style: Style;
  /** Check each answer on the way, or all of them at the end. */
  checks: "each" | "end";
  hasHints: boolean;
  order: "mixed" | "topic" | "easy";
  from: "all" | "new" | "missed";
  /** What was switched off, so new types and topics are in by default. */
  without: { types: QuestionType[]; levels: number[]; topics: string[] };
}
export const DEFAULT_SETTINGS: TestSettings = { count: null, minutes: 30, style: "written", checks: "end", hasHints: false, order: "mixed", from: "all", without: { types: [], levels: [], topics: [] } };

type Random = () => number;
export const topicOf = (question: { topic: string }) => question.topic || "No topic";
const topicKey = (question: { topic: string }) => topicOf(question).toLowerCase();

export function matching(questions: Question[], reviews: ReadonlyMap<string, Review>, { from, without }: TestSettings): Question[] {
  const topics = new Set(without.topics.map((t) => t.toLowerCase()));
  return questions.filter((q) => {
    if (without.types.includes(q.type) || without.levels.includes(q.difficulty) || topics.has(topicKey(q))) return false;
    const review = reviews.get(q.id);
    return from === "all" || (from === "new" ? !review : (review?.wrong ?? 0) > 0);
  });
}

/** Takes turns between topics, so a short test still covers all of them. */
export function pickFor(pool: Question[], count: number, order: TestSettings["order"], random: Random = Math.random): Question[] {
  const byTopic = new Map<string, Question[]>();
  for (const q of shuffled(pool, random)) byTopic.set(topicKey(q), [...(byTopic.get(topicKey(q)) ?? []), q]);
  const groups = [...byTopic.values()];
  const longest = Math.max(0, ...groups.map((g) => g.length));
  const turns = Array.from({ length: longest }, (_, i) => groups.flatMap((g) => g.slice(i, i + 1))).flat();
  const picked = shuffled(turns.slice(0, count), random);
  if (order === "topic") return picked.sort((a, b) => topicKey(a).localeCompare(topicKey(b)));
  return order === "easy" ? picked.sort((a, b) => a.difficulty - b.difficulty) : picked;
}

// ---- Asking it another way ----

const NEEDS_CHOICES = /\b(following|these|those|above|below|except|not|best|select|choose|pick)\b|\b(which|what) (one|statement|option)\b/i;
const NOT_TYPED = /\b(above|below|both|neither|all|none)\b|^(true|false|yes|no)$|\{\{/i;
const PLAIN_NUMBER = /^([+\-−]?[\d,]*\.?\d+)(?:\s+(\p{L}\S{0,11})|([%°]\S?))?$/u;

/** The same question without its choices, or null when it would not make sense or could not be marked fairly. */
function asTyped(question: Question): Question | null {
  if (question.type !== "choice" || question.answers.length !== 1) return null;
  const { choices, answers, typed = [], ...rest } = question;
  const answer = choices[answers[0]];
  if (NOT_TYPED.test(answer) || (!typed.length && NEEDS_CHOICES.test(question.prompt))) return null;
  const number = PLAIN_NUMBER.exec(answer);
  if (number) return { ...rest, type: "number", answer: number[1].replace(/,/g, "").replace("−", "-"), unit: number[2] ?? number[3] ?? "", tolerance: null, variables: [] };
  return typed.length || (answer.length <= 40 && answer.split(/\s+/).length <= 4) ? { ...rest, type: "text", accept: [answer, ...typed] } : null;
}

const wordsOf = (q: Question): string[] => (q.type === "text" ? q.accept : q.type === "blanks" && blanksOf(q.prompt).length === 1 ? blanksOf(q.prompt)[0] : []);

/** Wrong answers for a question with words: the mistakes it came with, then answers to others on its topic. */
function wrongWords(question: Question, pool: Question[]): string[] {
  const right = wordsOf(question);
  if (!right.length) return [];
  const others = pool.filter((q) => q.id !== question.id && topicKey(q) === topicKey(question)).flatMap((q) => wordsOf(q).slice(0, 1));
  const wrong: string[] = [];
  for (const word of [...(question.wrong ?? []), ...others]) if (!matchesText(word, right) && !matchesText(word, wrong)) wrong.push(word);
  return wrong.slice(0, 3);
}

/** The usual slips with a number: a factor of two or ten. */
const SLIPS = ["* 2", "/ 2", "* 10", "/ 10", "+ 1", "- 1"];
function numberChoices(question: QuestionOf<"number">, { env }: Drawing): string[] {
  const right = calcNumber(env, question.answer, Number.NaN);
  const slack = question.tolerance ?? Math.abs(right) * 0.01;
  const shown = (formula: string) => `${fill(env, `{{${formula}}}`)}${question.unit && ` ${question.unit}`}`;
  const choices = [shown(question.answer)];
  for (const formula of [...(question.wrong ?? []), ...SLIPS.map((slip) => `(${question.answer}) ${slip}`)]) {
    const value = calcNumber(env, formula, Number.NaN);
    if (choices.length < 4 && Number.isFinite(value) && Math.abs(value - right) > slack && !choices.includes(shown(formula))) choices.push(shown(formula));
  }
  return choices;
}

/** Whether a question can be asked in a style it was not written in. */
export function canAsk(question: Question, style: Style, pool: Question[]): boolean {
  if (style === "typed") return question.type !== "choice" || asTyped(question) !== null;
  return style === "written" || question.type === "choice" || question.type === "number" || wrongWords(question, pool).length >= 2;
}

/** Draws a question, with its numbers and order, in the style that was asked for. */
export function ask(question: Question, style: Style, pool: Question[], random: Random = Math.random): { question: Question; drawing: Drawing } {
  const asWritten = () => ({ question, drawing: draw(question, random) });
  if (style === "typed") {
    const typed = asTyped(question);
    return typed ? { question: typed, drawing: draw(typed, random) } : asWritten();
  }
  if (style === "written" || !canAsk(question, style, pool) || question.type === "choice") return asWritten();
  // The numbers are drawn first, since the choices depend on them.
  const drawing = draw(question, random);
  const { id, topic, difficulty, hints, explanation, solution, figure } = question;
  const choices = question.type === "number" ? numberChoices(question, drawing) : [wordsOf(question)[0], ...wrongWords(question, pool)];
  const prompt = question.type === "blanks" ? question.prompt.replace(BLANK, "____") : question.prompt;
  const asked: Question = { id, prompt, topic, difficulty, hints, explanation, solution, figure, type: "choice", choices, answers: [0] };
  return { question: asked, drawing: { env: drawing.env, order: draw(asked, random).order } };
}
