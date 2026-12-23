import { readSet } from "./read";
import type { Flashcard, Question, QuestionOf, StudySet } from "./types";

type Result = { set: StudySet; problems: string[] };

const START = /^(?:Q(?:uestion)?\s*\d*\s*[:.)]|\d{1,3}\s*[.)])\s+/i;
const LETTERED = /^\(?([A-Ha-h])[.)]\s+(.*)$/;
const ANSWER = /^(?:correct\s+)?(?:answer|ans)\s*[:=-]\s*(.+)$/i;
const KEY = /^\s*answer\s*(?:key|s)\s*:?\s*$/im;

/** "1. B  2. C" at the end of a practice exam. */
function readKey(text: string): Map<string, string> {
  return new Map([...text.matchAll(/(\d{1,3})\s*[.):-]?\s*\(?([A-Ha-h])\b/g)].map(([, number, letter]) => [number, letter]));
}

/** Groups lines into questions: a number or "Q:" always starts one, and so does an empty line once there is an answer. */
function splitQuestions(lines: string[]): string[][] {
  const groups: string[][] = [[]];
  let hasGap = false;
  for (const line of lines) {
    const current = groups[groups.length - 1];
    if (!line) {
      hasGap = true;
      continue;
    }
    const isPart = LETTERED.test(line) || ANSWER.test(line) || /^(?:[*\-=>?!~@]\s|.+\s(?:::|=>)\s)/.test(line);
    if (current.length && (START.test(line) || line.startsWith("# ") || current[0].startsWith("# ") || (hasGap && !isPart))) groups.push([line]);
    else current.push(line);
    hasGap = false;
  }
  return groups.filter((group) => group.length);
}

/**
 * Reads questions typed in a few keystrokes, or pasted from a practice exam:
 *   * right choice   - wrong choice   = short or number answer   > next in order   left :: right
 *   item => group   ~ model answer   ? hint   ! explanation   # topic   [[blank]] in the question
 *   @ m = 2 to 12 step 1   draws a number for {{m}}, and the answer is then a formula: = m * 9.8 ± 0.1 [N]
 */
export function readWritten(text: string): Result {
  const [body, ...rest] = text.replace(/\r/g, "").split(KEY);
  const key = readKey(rest.join("\n"));
  let topic = "";
  const questions: Record<string, unknown>[] = [];
  for (const group of splitQuestions(body.split("\n").map((line) => line.trim()))) {
    if (group[0].startsWith("# ")) {
      topic = group[0].slice(2).trim();
      continue;
    }
    const number = /^\D*(\d{1,3})\s*[.)]/.exec(group[0])?.[1];
    const prompt: string[] = [];
    const choices: { text: string; isRight: boolean }[] = [];
    const found = { answers: [] as string[], order: [] as string[], pairs: [] as string[][], hints: [] as string[], explanation: [] as string[], model: [] as string[], sorted: [] as string[][], variables: [] as object[] };
    let letter = number === undefined ? undefined : key.get(number);
    group.forEach((line, i) => {
      const lettered = LETTERED.exec(line);
      const answer = ANSWER.exec(line);
      const pair = line.split(/\s+::\s+/);
      const sorted = line.split(/\s+=>\s+/);
      const drawn = /^@\s*(\w+)\s*=\s*(\S+)\s+to\s+(\S+)(?:\s+step\s+(\S+))?$/.exec(line);
      const value = line.slice(1).trim();
      if (i === 0) prompt.push(line.replace(START, ""));
      else if (/^[*-]\s/.test(line)) choices.push({ text: value, isRight: line[0] === "*" });
      else if (/^=\s/.test(line)) found.answers.push(...(found.variables.length ? [value] : value.split("|")));
      else if (/^>\s/.test(line)) found.order.push(value);
      else if (/^\?\s/.test(line)) found.hints.push(value);
      else if (/^!\s/.test(line)) found.explanation.push(value);
      else if (/^~\s/.test(line)) found.model.push(value);
      else if (drawn) found.variables.push({ id: drawn[1], min: drawn[2], max: drawn[3], step: drawn[4] });
      else if (pair.length === 2) found.pairs.push(pair);
      else if (sorted.length === 2) found.sorted.push(sorted);
      else if (lettered) choices.push({ text: lettered[2].replace(/\s*\*$/, ""), isRight: /\*$/.test(lettered[2]) });
      else if (answer && choices.length) letter = /^\(?([A-Ha-h])\b/.exec(answer[1])?.[1];
      else if (answer) found.answers.push(...answer[1].split("|"));
      else prompt.push(line);
    });
    const base = { topic, prompt: prompt.join("\n"), hints: found.hints, explanation: found.explanation.join("\n") };
    const marked = choices.flatMap((c, i) => (c.isRight ? [i] : []));
    const [first = ""] = found.answers;
    const amount = found.variables.length ? ".+?" : "[+-]?[\\d.,]+(?:e[+-]?\\d+)?";
    const unit = found.variables.length ? "\\[(.*)\\]" : "\\[?([^\\d\\s\\]].*?)\\]?";
    const numeric = new RegExp(`^(${amount})\\s*(?:(?:±|\\+-)\\s*([\\d.]+))?\\s*(?:${unit})?$`, "i").exec(first.trim());
    questions.push({
      ...base,
      ...(choices.length
        ? { type: "choice", choices: choices.map((c) => c.text), answers: marked.length ? marked : (letter ?? []) }
        : found.sorted.length
          ? { type: "sort", groups: [...new Set(found.sorted.map(([, group]) => group))], items: found.sorted.map(([text, group]) => ({ text, group })) }
        : found.pairs.length
          ? { type: "match", pairs: found.pairs }
          : found.order.length
            ? { type: "order", items: found.order }
            : found.model.length
              ? { type: "open", model: found.model.join("\n") }
              : found.answers.length === 1 && numeric
                ? { type: "number", variables: found.variables, answer: found.variables.length ? numeric[1] : numeric[1].replace(/,/g, ""), tolerance: numeric[2] === undefined ? null : Number(numeric[2]), unit: numeric[3] ?? "" }
                : found.answers.length
                  ? { type: "text", accept: found.answers }
                  : { type: "blanks" }),
    });
  }
  const result = readSet({ questions });
  return {
    set: result.set,
    problems: result.problems.map((p) => p.replace("it has no [[blank]] in its text", "no answer is marked").replace("its right answer is not one of the choices", "no right choice is marked")),
  };
}

const flat = (text: string) => text.replace(/\s*\n\s*/g, " ");
/** The question in the format readWritten reads, for editing. */
export function toWritten(q: Question): string {
  const lines: string[] = q.topic ? [`# ${q.topic}`] : [];
  lines.push(...q.prompt.split("\n").filter((line) => line.trim()));
  if (q.type === "choice") lines.push(...q.choices.map((c, i) => `${q.answers.includes(i) ? "*" : "-"} ${flat(c)}`));
  if (q.type === "number") {
    lines.push(...q.variables.map((v) => `@ ${v.id} = ${v.min} to ${v.max} step ${v.step}`));
    lines.push(`= ${q.answer}${q.tolerance === null ? "" : ` ± ${q.tolerance}`}${q.unit && ` [${q.unit}]`}`);
  }
  if (q.type === "text") lines.push(`= ${q.accept.join(" | ")}`);
  if (q.type === "order") lines.push(...q.items.map((item) => `> ${flat(item)}`));
  if (q.type === "match") lines.push(...q.pairs.map(([left, right]) => `${flat(left)} :: ${flat(right)}`));
  if (q.type === "sort") lines.push(...q.items.map((item) => `${flat(item.text)} => ${q.groups[item.group]}`));
  if (q.type === "open") lines.push(`~ ${flat(q.model)}`);
  lines.push(...q.hints.map((hint) => `? ${flat(hint)}`));
  if (q.explanation) lines.push(...q.explanation.split("\n").filter((line) => line.trim()).map((line) => `! ${line}`));
  return lines.join("\n");
}
/** The question as edited. It stays the same one, so what is known about it is kept, along with parts the text cannot show. */
export function editWritten(old: Question, text: string): Question {
  const { set, problems } = readWritten(text);
  if (problems.length) throw new Error(problems[0].replace(/^Question \d+: /, "This does not work yet: "));
  if (set.questions.length !== 1) throw new Error("Keep it to one question.");
  const [question] = set.questions;
  const kept = question.type === "sort" && old.type === "sort" && old.groups.every((g) => question.groups.includes(g)) ? regroup(question, old.groups) : question;
  const points = kept.type === "open" && old.type === "open" ? { points: old.points } : {};
  // Other wordings and usual mistakes belong to the old answer, so they go when it changes.
  const { typed, wrong } = answerOf(old) === answerOf(kept) ? old : {};
  return { ...kept, ...points, ...(typed && { typed }), ...(wrong && { wrong }), id: old.id, difficulty: old.difficulty, solution: old.solution, figure: old.figure };
}
const answerOf = (q: Question) => JSON.stringify(q.type === "choice" ? q.answers.map((i) => q.choices[i]) : q.type === "number" ? [q.answer, q.variables] : q.type === "text" ? q.accept : q.type === "blanks" ? q.prompt : q.type);
/** Groups are listed as items mention them, so put them back in the order they had. */
const regroup = (question: QuestionOf<"sort">, order: string[]): Question => {
  const groups = [...order, ...question.groups.filter((g) => !order.includes(g))];
  return { ...question, groups, items: question.items.map((item) => ({ ...item, group: groups.indexOf(question.groups[item.group]) })) };
};

/** Two columns, as copied from a spreadsheet, Anki's text export or a list of terms. */
export function readCards(text: string): Result {
  const lines = text.replace(/\r/g, "").split("\n");
  const separator = { tab: "\t", comma: ",", semicolon: ";", pipe: "|", colon: ":" }[/^#separator:(\w+)/im.exec(text)?.[1].toLowerCase() ?? ""] ?? "\t";
  const plain = (field: string) =>
    field
      .trim()
      .replace(/^"([\s\S]*)"$/, "$1")
      .replace(/""/g, '"')
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<[^>]+>|\[sound:[^\]]+\]/g, "")
      .replace(/&nbsp;/g, " ")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&amp;/g, "&");
  const problems: string[] = [];
  const flashcards = lines.flatMap((line, i) => {
    if (!line.trim() || /^#\w[\w ]*:/.test(line)) return [];
    const parts = line.includes(separator) ? line.split(separator) : line.split(/\s+(?:::|[-–—])\s+|:\s+/);
    const [front, back] = [parts[0], line.includes(separator) ? parts[1] : parts.slice(1).join(" - ")].map((p) => plain(p ?? ""));
    if (front && back) return [{ front, back }];
    problems.push(`Line ${i + 1}: there is no second column (${line.trim().slice(0, 40)})`);
    return [];
  });
  return { set: readSet({ flashcards }).set, problems };
}

const NOT_TERMS = /^(note|notes|example|examples|figure|fig|table|chapter|page|slide|step|warning|tip|source|see|http|https|e\.g|i\.e|question|answer|objective|objectives|homework|due|today|agenda|name|date|this|that|these|those|it|they|there|he|she|we|you|i|here|what|which|who|how|why|when|where|if|but|and|so|one|some|all|most|many|each|his|her|their|its|our)\b/i;
const isTerm = (text: string) => text.length > 1 && text.length <= 60 && text.split(/\s+/).length <= 6 && /^\p{L}/u.test(text) && !NOT_TERMS.test(text) && !/[.?!;]/.test(text);

/** Finds terms and their definitions in notes and slides, by how they are written. */
export function findTerms(text: string): Omit<Flashcard, "id">[] {
  const found = new Map<string, Omit<Flashcard, "id">>();
  const add = (term: string, meaning: string) => {
    const front = term.replace(/^[•▪●○\-*\d.)\s]+/, "").replace(/^(?:the|an?)\s+/i, "").trim();
    const back = meaning.trim();
    if (!isTerm(front) || back.split(/\s+/).length < 3 || back.length > 400 || found.has(front.toLowerCase())) return;
    found.set(front.toLowerCase(), { front: front[0].toUpperCase() + front.slice(1), back: back[0].toUpperCase() + back.slice(1) });
  };
  for (const line of text.replace(/\r/g, "").split("\n")) {
    const pair = /^(.{2,70}?)(?::\s+|\s+[–—-]\s+|\t+)(.+)$/.exec(line.trim());
    if (pair) add(pair[1], pair[2]);
  }
  // Slides and PDFs break sentences over lines.
  for (const sentence of text.replace(/\s*\n\s*(?=\p{Ll})/gu, " ").split(/(?<=[.!?])\s+|\n+/)) {
    const defined = /^(.{2,70}?)\s+(?:is|are|was|were)\s+(?:defined as\s+|called\s+)?((?:an?|the|any|when)\s.+)$/i.exec(sentence.trim()) ?? /^(.{2,70}?)\s+(?:refers? to|means)\s+(.+)$/i.exec(sentence.trim());
    if (defined) add(defined[1], defined[2]);
  }
  return [...found.values()].slice(0, 200);
}

/** Practice questions made from flashcards. The same cards always give the same questions, so repeating it adds nothing twice. */
export function questionsFromCards(cards: Omit<Flashcard, "id">[], topic = ""): StudySet["questions"] {
  const unique = [...new Map(cards.map((card) => [card.front.toLowerCase(), card])).values()];
  const others = (index: number, side: "front" | "back") => {
    const right = unique[index][side].toLowerCase();
    const rest = [...unique.slice(index + 1), ...unique.slice(0, index)].map((card) => card[side]).filter((text) => text.toLowerCase() !== right);
    // Answers of about the same length are harder to tell apart at a glance.
    return [...new Set(rest)].sort((a, b) => Math.abs(a.length - right.length) - Math.abs(b.length - right.length)).slice(0, 3);
  };
  const questions: Record<string, unknown>[] = unique.map((card, i) => {
    const isQuestion = card.front.endsWith("?") || card.front.length > card.back.length;
    const [asked, answer, side] = isQuestion ? ([card.front, card.back, "back"] as const) : ([card.back, card.front, "front"] as const);
    const wrong = others(i, side);
    const prompt = isQuestion ? asked : `Which term fits?\n${asked}`;
    // Typing the answer is harder than picking it, so every third short one is typed.
    if (wrong.length < 3 || (i % 3 === 2 && answer.split(/\s+/).length <= 3)) return { type: "text", topic, prompt, accept: [answer], difficulty: 2 };
    const answers = [i % 4];
    return { type: "choice", topic, prompt, choices: [...wrong.slice(0, i % 4), answer, ...wrong.slice(i % 4)], answers, difficulty: 1 };
  });
  const short = unique.filter((card) => card.front.length <= 40 && card.back.length <= 120);
  for (let i = 0; i + 4 <= short.length; i += 5) {
    questions.push({ type: "match", topic, prompt: "Match each term with its meaning", pairs: short.slice(i, i + 5).map((card) => [card.front, card.back]) });
  }
  return readSet({ questions }).set.questions;
}
