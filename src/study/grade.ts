import { calcNumber, type Env, fill, makeEnv, type Value } from "./expr";
import { BLANK } from "./read";
import type { Question } from "./types";

/**
 * A student's answer. Positions refer to the question's own lists, whatever order they were shown in:
 * the chosen choices, the items in the order the student picked them, or for each left side or item the chosen right side or group.
 */
export type Response = string | string[] | (number | null)[];
type Random = () => number;

export function shuffled<T>(items: readonly T[], random: Random = Math.random): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

export interface Drawing {
  env: Env;
  /** The order to show choices, items or right sides in. */
  order: number[];
}

/** Picks new numbers and a new order, so a question cannot be learned by its looks. */
export function draw(question: Question, random: Random = Math.random): Drawing {
  const scope = new Map<string, Value>();
  if (question.type === "number") {
    for (const { id, min, max, step } of question.variables) {
      const steps = Math.floor((max - min) / step + 1e-9);
      scope.set(id, Number((min + step * Math.floor(random() * (steps + 1))).toPrecision(12)));
    }
  }
  return { env: makeEnv(scope), order: orderFor(question, random) };
}
function orderFor(question: Question, random: Random): number[] {
  if (question.type === "choice") {
    const all = question.choices.map((_, i) => i);
    // "All of the above" and True / False only make sense where they are.
    const isFixed = question.choices.some((c) => /\b(above|below)\b|^(both|neither) |^true$/i.test(c));
    return isFixed ? all : shuffled(all, random);
  }
  const count = question.type === "order" || question.type === "sort" ? question.items.length : question.type === "match" ? question.pairs.length : 0;
  const all = Array.from({ length: count }, (_, i) => i);
  const order = shuffled(all, random);
  // Showing items in the right order would give the answer away.
  return (question.type === "order" || question.type === "match") && order.every((v, i) => v === i) ? order.reverse() : order;
}

export function emptyResponse(question: Question): Response {
  switch (question.type) {
    case "choice":
    case "order":
      return [];
    case "blanks":
      return blanksOf(question.prompt).map(() => "");
    case "match":
      return question.pairs.map(() => null);
    case "sort":
      return question.items.map(() => null);
    default:
      return "";
  }
}
export function isAnswered(question: Question, response: Response): boolean {
  if (question.type === "order") return response.length === question.items.length;
  if (typeof response === "string") return response.trim() !== "";
  return response.length > 0 && response.every((part) => part !== null && part !== "");
}

export const blanksOf = (prompt: string) => [...prompt.matchAll(BLANK)].map((match) => match[1].split("|").map((s) => s.trim()));

const simplify = (text: string) =>
  text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}+\-/%.]+/gu, " ")
    .trim()
    .replace(/^(the|an?) |\.+$/g, "");

/** How many letters must change to turn one word into the other. */
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + Number(a[i - 1] !== b[j - 1]));
    row = next;
  }
  return row[b.length];
}
/** One slip is forgiven in longer words, but not when it makes another word or number. */
export function matchesText(answer: string, accepted: string[]): boolean {
  const given = simplify(answer);
  if (!given) return false;
  return accepted.map(simplify).some((right) => given === right || (right.length >= 7 && !/\d/.test(right) && distance(given, right) <= 1));
}

/** Reads "1,200", "3/4", "2.5e3", "1.2 × 10^4" or "9.8 m/s". */
export function parseNumber(text: string): number {
  const clean = text
    .trim()
    .replace(/−/g, "-")
    .replace(/,(?=\d{3}(\D|$))/g, "")
    .replace(/\s*[×x*]\s*10\s*\^?\s*\{?([+-]?\d+)\}?/i, "e$1");
  const match = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(?:\s*\/\s*(\d+\.?\d*))?/i.exec(clean);
  return match ? Number(match[1]) / Number(match[2] ?? 1) : Number.NaN;
}

const same = (a: string | undefined, b: string | undefined) => a !== undefined && a === b;

/** Whether an answer is right, and each of its parts. Null when only the student can tell. */
export function grade(question: Question, env: Env, response: Response): { isRight: boolean; parts: boolean[] } | null {
  const all = (parts: boolean[]) => ({ isRight: parts.length > 0 && parts.every(Boolean), parts });
  const text = typeof response === "string" ? response : "";
  const list = typeof response === "string" ? [] : response;
  switch (question.type) {
    case "choice":
      return all([list.length === question.answers.length && question.answers.every((a) => (list as (number | null)[]).includes(a))]);
    case "number": {
      const right = calcNumber(env, question.answer, Number.NaN);
      // Without a stated tolerance, allow for rounding.
      const slack = question.tolerance ?? Math.abs(right) * 0.01;
      return all([Math.abs(parseNumber(text) - right) <= slack + 1e-9]);
    }
    case "text":
      return all([matchesText(text, question.accept)]);
    case "blanks":
      return all(blanksOf(question.prompt).map((accepted, i) => matchesText(String(list[i] ?? ""), accepted)));
    // Two items may read the same, so texts are compared rather than positions.
    case "order":
      return all(question.items.map((item, i) => same(question.items[list[i] as number], item)));
    case "match":
      return all(question.pairs.map(([, right], i) => same(question.pairs[list[i] as number]?.[1], right)));
    case "sort":
      return all(question.items.map((item, i) => list[i] === item.group));
    case "open":
      return null;
  }
}

/** The right answer in words, for reviews and lists. */
export function rightAnswer(question: Question, env: Env): string {
  switch (question.type) {
    case "choice":
      return question.answers.map((i) => question.choices[i]).join(", ");
    case "number":
      return `${fill(env, `{{${question.answer}}}`)}${question.unit && ` ${question.unit}`}`;
    case "text":
      return question.accept[0];
    case "blanks":
      return blanksOf(question.prompt)
        .map(([first]) => first)
        .join(", ");
    case "order":
      return question.items.join(" → ");
    case "match":
      return question.pairs.map(([left, right]) => `${left}: ${right}`).join("; ");
    case "sort":
      return question.items.map((item) => `${item.text}: ${question.groups[item.group]}`).join("; ");
    case "open":
      return question.model;
  }
}

/** What the student answered, in words. Empty when they did not. */
export function givenAnswer(question: Question, response: Response): string {
  if (typeof response === "string") return response.trim() && `${response.trim()}${question.type === "number" && question.unit ? ` ${question.unit}` : ""}`;
  const at = <T>(items: T[], i: string | number | null) => (typeof i === "number" ? items[i] : undefined);
  switch (question.type) {
    case "choice":
      return response.map((i) => at(question.choices, i)).join(", ");
    case "blanks":
      return response.some(Boolean) ? response.map((text) => text || "–").join(", ") : "";
    case "order":
      return response.map((i) => at(question.items, i)).join(" → ");
    case "match":
      return response.some((i) => i !== null) ? question.pairs.map(([left], i) => `${left}: ${at(question.pairs, response[i])?.[1] ?? "–"}`).join("; ") : "";
    case "sort":
      return response.some((i) => i !== null) ? question.items.map((item, i) => `${item.text}: ${at(question.groups, response[i]) ?? "–"}`).join("; ") : "";
    default:
      return "";
  }
}
