import { asText, isObject } from "../ingest/aiJson";
import { compile, compileText, inOrder } from "./expr";
import {
  type Block,
  type ConceptMap,
  type Drawn,
  type Flashcard,
  type FormulaText,
  type Idea,
  type Lesson,
  type Note,
  type Question,
  type RichText,
  type ScenarioStep,
  type Shape,
  type ShapeKind,
  type StudySet,
  TONES,
  type Tone,
  type Variable,
} from "./types";

type Item = Record<string, unknown>;
type Names = ReadonlySet<string>;

const NO_NAMES: Names = new Set();

const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : value === undefined || value === null ? [] : [value]);
const itemsOf = (value: unknown) => listOf(value).filter(isObject);
/** Text, or a number written as one. */
const textOf = (value: unknown) => (typeof value === "number" ? String(value) : asText(value));
const textsOf = (value: unknown) => listOf(value).map(textOf).filter(Boolean);
const numberOf = (value: unknown, otherwise: number) => {
  const number = typeof value === "string" && value.trim() ? Number(value) : value;
  return typeof number === "number" && Number.isFinite(number) ? number : otherwise;
};
/** The first of several names an AI may have used for the same thing. */
const pick = (item: Item, ...names: string[]) => names.map((name) => item[name]).find((value) => value !== undefined && value !== null);
const reasonOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** A short id that is the same for the same content, so adding something twice adds it once. */
function idFor(content: unknown): string {
  let [a, b] = [0xdeadbeef, 0x41c6ce57];
  for (const c of JSON.stringify(content)) {
    const code = c.codePointAt(0) ?? 0;
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36);
}

function formula(value: unknown, names: Names): FormulaText {
  const source = typeof value === "boolean" ? String(Number(value)) : textOf(value);
  if (!source) throw new Error("a formula is missing");
  compile(source, names);
  return source;
}
const optionalFormula = (value: unknown, names: Names) => (value === undefined || value === null || value === "" ? null : formula(value, names));
function rich(value: unknown, names: Names): RichText {
  const text = textOf(value);
  compileText(text, names);
  return text;
}
function need<T>(value: T, what: string): NonNullable<T> {
  if (!value || (Array.isArray(value) && !value.length)) throw new Error(`it has no ${what}`);
  return value;
}

const isName = (id: string) => /^[A-Za-z_]\w*$/.test(id) && !["and", "or", "not", "if"].includes(id);
/** Variables come as a list with ids, or as an object keyed by name. */
const namedItems = (value: unknown): Item[] =>
  isObject(value) ? Object.entries(value).map(([id, rest]) => (isObject(rest) ? { ...rest, id } : { id, formula: rest, value: rest })) : itemsOf(value);

// ---- Questions ----

const TYPE_NAMES: Record<string, Question["type"]> = {
  choice: "choice", multiple_choice: "choice", mcq: "choice", multi: "choice", multi_select: "choice", select_all: "choice", true_false: "choice", boolean: "choice",
  number: "number", numeric: "number", calculation: "number",
  text: "text", short_answer: "text", short: "text",
  blanks: "blanks", blank: "blanks", fill_blank: "blanks", fill_in_the_blank: "blanks", cloze: "blanks",
  order: "order", ordering: "order", sequence: "order",
  match: "match", matching: "match",
  sort: "sort", categorize: "sort", classify: "sort", group: "sort",
  open: "open", essay: "open", explain: "open", free_response: "open",
}; // prettier-ignore
const typeName = (item: Item) => asText(item.type).toLowerCase().replace(/[\s-]+/g, "_");
export const BLANK = /\[\[(.+?)\]\]/g;

/** Right answers as positions, letters, or the text of the choice. */
function answersOf(value: unknown, choices: string[]): number[] {
  const found = listOf(value).map((answer) => {
    if (typeof answer === "number") return answer;
    if (typeof answer === "boolean") return choices.findIndex((c) => c.toLowerCase() === String(answer));
    const text = asText(answer);
    const same = choices.findIndex((c) => c.toLowerCase() === text.toLowerCase());
    if (same >= 0) return same;
    return /^[A-Za-z]$/.test(text) ? text.toUpperCase().charCodeAt(0) - 65 : /^\d+$/.test(text) ? Number(text) : -1;
  });
  if (!found.length || !found.every((i) => i in choices)) throw new Error("its right answer is not one of the choices");
  return [...new Set(found)].sort((a, b) => a - b);
}

function readDrawn(value: unknown): Drawn[] {
  return namedItems(value).map((v) => {
    const id = textOf(pick(v, "id", "name"));
    if (!isName(id)) throw new Error(`"${id}" cannot be the name of a variable`);
    const [min, max] = [numberOf(v.min, Number.NaN), numberOf(v.max, Number.NaN)];
    if (!(min <= max)) throw new Error(`variable "${id}" needs a min and a max`);
    const step = numberOf(v.step, 1);
    return { id, min, max, step: step > 0 ? step : 1 };
  });
}

function readAnswer(item: Item, names: Names) {
  const type = TYPE_NAMES[typeName(item)] ?? (item.choices ? "choice" : undefined);
  switch (type) {
    case "choice": {
      const isTrueFalse = ["true_false", "boolean"].includes(typeName(item));
      const choices = item.choices || !isTrueFalse ? listOf(pick(item, "choices", "options")).map(textOf) : ["True", "False"];
      if (choices.length < 2 || choices.some((c) => !c)) throw new Error("it needs at least two choices");
      return { type, choices, answers: answersOf(pick(item, "answers", "answer", "correct"), choices) };
    }
    case "number":
      return {
        type,
        answer: formula(pick(item, "answer", "formula"), names),
        tolerance: item.tolerance === undefined || item.tolerance === null ? null : Math.abs(numberOf(item.tolerance, 0)),
        unit: textOf(item.unit),
        variables: readDrawn(item.variables),
      };
    case "text":
      return { type, accept: need(textsOf(pick(item, "accept", "answers", "answer")), "accepted answers") };
    case "blanks":
      if (![...textOf(pick(item, "prompt", "question", "text")).matchAll(BLANK)].length) throw new Error("it has no [[blank]] in its text");
      return { type };
    case "order": {
      const items = textsOf(pick(item, "items", "answer"));
      if (items.length < 2) throw new Error("it needs at least two items to order");
      return { type, items };
    }
    case "match": {
      const pairs = listOf(item.pairs).flatMap((pair): [string, string][] => {
        const [left, right] = Array.isArray(pair) ? pair.map(textOf) : isObject(pair) ? [textOf(pick(pair, "left", "term")), textOf(pick(pair, "right", "definition", "match"))] : [];
        return left && right ? [[left, right]] : [];
      });
      if (pairs.length < 2) throw new Error("it needs at least two pairs");
      return { type, pairs };
    }
    case "sort": {
      const groups = textsOf(pick(item, "groups", "categories"));
      const items = itemsOf(item.items).map((i) => {
        const wanted = pick(i, "group", "category");
        return { text: textOf(pick(i, "text", "item")), group: typeof wanted === "number" ? wanted : groups.findIndex((g) => g.toLowerCase() === textOf(wanted).toLowerCase()) };
      });
      if (groups.length < 2 || !items.length || items.some((i) => !i.text || !(i.group in groups))) throw new Error("its items do not all belong to one of its groups");
      return { type, groups, items };
    }
    case "open":
      return { type, model: need(textOf(pick(item, "model", "answer", "model_answer")), "model answer"), points: textsOf(pick(item, "points", "rubric")) };
    default:
      throw new Error(`"${asText(item.type) || "no type"}" is not a kind of question Helpmi knows`);
  }
}

function readQuestion(item: Item, keepId: boolean, report: Reading["report"]): Question {
  const answerPart = readAnswerWithNames(item);
  const names: Names = new Set(answerPart.type === "number" ? answerPart.variables.map((v) => v.id) : []);
  const typed = answerPart.type === "choice" ? textsOf(item.typed) : [];
  const wrong = ["number", "text", "blanks"].includes(answerPart.type) ? textsOf(pick(item, "wrong", "distractors")).filter((w) => answerPart.type !== "number" || isFormula(w, names)) : [];
  const rest = {
    prompt: need(rich(pick(item, "prompt", "question", "text"), names), "question text"),
    topic: textOf(item.topic),
    difficulty: Math.min(3, Math.max(1, Math.round(numberOf(item.difficulty, 2)))) as Question["difficulty"],
    hints: listOf(pick(item, "hints", "hint")).map((h) => rich(h, names)).filter(Boolean),
    explanation: rich(item.explanation, names),
    solution: listOf(item.solution).map((s) => rich(s, names)).filter(Boolean),
    figure: isObject(item.figure) ? readFigure(item.figure, names, report) : null,
    ...answerPart,
    ...(typed.length > 0 && { typed }),
    ...(wrong.length > 0 && { wrong }),
  };
  return { id: (keepId && asText(item.id)) || idFor(rest), ...rest };
}
/** A wrong answer that cannot be worked out is dropped, since the question works without it. */
function isFormula(value: string, names: Names): boolean {
  try {
    return Boolean(formula(value, names));
  } catch {
    return false;
  }
}
function readAnswerWithNames(item: Item) {
  const names = TYPE_NAMES[typeName(item)] === "number" ? new Set(readDrawn(item.variables).map((v) => v.id)) : NO_NAMES;
  return readAnswer(item, names);
}

const FIGURES = ["plot", "bars", "diagram", "table"];
/** A picture beside something else, which is kept when the picture is broken. */
function readFigure(item: Item, names: Names, report: Reading["report"]): Block | null {
  try {
    if (!FIGURES.includes(typeName(item))) throw new Error(`"${asText(item.type) || "no type"}" is not a kind of picture Helpmi can draw`);
    return readBlock(item, { names, settable: NO_NAMES, keepId: false, report });
  } catch (e) {
    report(`Its picture was left out: ${reasonOf(e)}`);
    return null;
  }
}

// ---- Lessons ----

function readVariable(item: Item): Variable {
  const id = textOf(pick(item, "id", "name"));
  if (!isName(id)) throw new Error(`"${id}" cannot be the name of a variable`);
  const label = textOf(item.label) || id;
  const options = itemsOf(item.options).map((o, i) => ({ label: textOf(o.label) || String(i + 1), value: numberOf(o.value, i) }));
  const base = { id, label, unit: textOf(item.unit), options: [] as Variable["options"], canPlay: false };
  if (options.length) {
    const values = options.map((o) => o.value);
    return { ...base, kind: "choice", options, min: Math.min(...values), max: Math.max(...values), step: 1, value: numberOf(item.value, values[0]) };
  }
  if (typeof item.value === "boolean" || ["toggle", "switch", "checkbox"].includes(asText(item.kind) || typeName(item))) {
    return { ...base, kind: "toggle", min: 0, max: 1, step: 1, value: Number(item.value === true || item.value === 1) };
  }
  const [min, max] = [numberOf(item.min, 0), numberOf(item.max, 100)];
  if (!(min < max)) throw new Error(`variable "${id}" needs a max above its min`);
  const step = numberOf(item.step, 0);
  return {
    ...base,
    kind: "slider",
    min,
    max,
    // A slider needs somewhere to stop, but not a million places.
    step: step > 0 && (max - min) / step <= 10_000 ? step : (max - min) / 100,
    value: Math.min(max, Math.max(min, numberOf(item.value, min))),
    canPlay: pick(item, "play", "canPlay", "animate") === true,
  };
}

const toneOf = (value: unknown, otherwise: Tone): Tone => {
  const name = asText(value).toLowerCase();
  const known = { orange: "amber", yellow: "amber", gray: "muted", grey: "muted", black: "ink", navy: "accent", pink: "purple", transparent: "none" }[name] ?? name;
  return TONES.find((t) => t === known) ?? otherwise;
};

const SHAPES: Record<ShapeKind, string[]> = {
  rect: ["x", "y", "w", "h"],
  circle: ["x", "y", "r"],
  ellipse: ["x", "y", "rx", "ry"],
  line: ["x1", "y1", "x2", "y2"],
  arrow: ["x1", "y1", "x2", "y2"],
  text: ["x", "y"],
  polygon: [],
  polyline: [],
};
const EXTRA_NUMBERS = ["rotate", "opacity", "size", "width", "r"];

function readShape(item: Item, outer: Names): Shape {
  const kind = asText(pick(item, "kind", "type", "shape")).toLowerCase() as ShapeKind;
  if (!Object.keys(SHAPES).includes(kind)) throw new Error(`"${kind}" is not a shape Helpmi can draw`);
  let repeat: Shape["repeat"] = null;
  if (isObject(item.repeat)) {
    const id = textOf(pick(item.repeat, "id", "var")) || "i";
    if (!isName(id)) throw new Error(`"${id}" cannot be the name of a counter`);
    repeat = { id, count: formula(item.repeat.count, outer) };
  }
  const names: Names = repeat ? new Set([...outer, repeat.id]) : outer;
  const source = isObject(item.numbers) ? { ...item, ...item.numbers } : item;
  const spelled: Item = { ...source, w: pick(source, "w", "width"), h: pick(source, "h", "height"), x: pick(source, "x", "cx"), y: pick(source, "y", "cy") };
  if (kind === "rect") delete spelled.width;
  const numbers: Shape["numbers"] = {};
  for (const name of SHAPES[kind]) {
    if (spelled[name] === undefined) throw new Error(`a ${kind} has no "${name}"`);
    numbers[name] = formula(spelled[name], names);
  }
  for (const name of EXTRA_NUMBERS) {
    const extra = optionalFormula(spelled[name], names);
    if (extra !== null) numbers[name] = extra;
  }
  const points = listOf(item.points)
    .filter(Array.isArray)
    .map(([x, y]): [string, string] => [formula(x, names), formula(y, names)]);
  if (kind.startsWith("poly") && points.length < 2) throw new Error(`a ${kind} needs points`);
  const isLine = ["line", "arrow", "polyline"].includes(kind);
  return {
    kind,
    numbers,
    points,
    text: kind === "text" ? rich(item.text, names) : null,
    fill: toneOf(pick(item, "fill", "color"), kind === "text" ? "ink" : isLine ? "none" : "accent"),
    stroke: toneOf(pick(item, "stroke", ...(isLine ? ["color"] : [])), isLine ? "ink" : "none"),
    isDashed: pick(item, "dashed", "isDashed") === true,
    label: textOf(item.label),
    info: item.info ? rich(item.info, names) : null,
    show: optionalFormula(item.show, names),
    repeat,
  };
}

function readScenario(value: unknown): ScenarioStep[] {
  const steps = itemsOf(value)
    .map((s) => ({ id: textOf(s.id), text: textOf(s.text), options: itemsOf(s.options) }))
    .filter((s) => s.id && s.text);
  const known = new Set(steps.map((s) => s.id));
  if (!steps.some((s) => s.options.length)) throw new Error("it has no choices to make");
  return steps.map((step) => ({
    ...step,
    options: step.options
      .map((o) => ({ label: textOf(o.label), feedback: textOf(o.feedback), next: known.has(textOf(o.next)) ? textOf(o.next) : null }))
      .filter((o) => o.label),
  }));
}

interface Reading {
  names: Names;
  /** The variables a step or a slider may change. */
  settable: Names;
  keepId: boolean;
  report: (problem: string) => void;
}

/** Keeps the parts that work and reports the ones that do not. */
function readEach<T>(value: unknown, what: string, report: Reading["report"], read: (item: Item, index: number) => T): T[] {
  return itemsOf(value).flatMap((item, i) => {
    try {
      return [read(item, i)];
    } catch (e) {
      report(`${what} ${i + 1}: ${reasonOf(e)}`);
      return [];
    }
  });
}

function readBlock(item: Item, reading: Reading): Block {
  const { names, settable, report } = reading;
  const type = typeName(item);
  const show = optionalFormula(item.show, names);
  const title = textOf(item.title);
  switch (type) {
    case "text":
      return { show, type, text: need(rich(item.text, names), "text") };
    case "callout": {
      const tone = asText(pick(item, "tone", "kind"));
      return { show, type, tone: tone === "warning" || tone === "example" ? tone : "key", title, text: need(rich(item.text, names), "text") };
    }
    case "controls": {
      const variables = (item.variables === undefined ? [...settable] : textsOf(item.variables)).filter((id) => settable.has(id));
      return { show, type, variables: need(variables, "variables to control") };
    }
    case "readout":
      return { show, type, items: need(itemsOf(item.items).map((i) => ({ label: textOf(i.label), value: rich(i.value, names) })), "values") };
    case "plot": {
      const x = isObject(item.x) ? item.x : {};
      const y = isObject(item.y) ? item.y : {};
      const inside = new Set([...names, "x"]);
      const curves = itemsOf(item.curves).map((c, i) => ({ label: textOf(c.label), y: formula(pick(c, "y", "formula"), inside), tone: toneOf(pick(c, "tone", "color"), (["blue", "amber", "purple", "green", "red"] as const)[i % 5]) }));
      return {
        show,
        type,
        title,
        xLabel: textOf(pick(item, "xLabel") ?? x.label),
        yLabel: textOf(pick(item, "yLabel") ?? y.label),
        min: formula(pick(item, "min") ?? x.min ?? 0, names),
        max: formula(pick(item, "max") ?? x.max ?? 10, names),
        yMin: optionalFormula(pick(item, "yMin") ?? y.min, names),
        yMax: optionalFormula(pick(item, "yMax") ?? y.max, names),
        curves: need(curves, "curves"),
        points: itemsOf(item.points).map((p) => ({ label: textOf(p.label), x: formula(p.x, names), y: formula(p.y, names) })),
      };
    }
    case "bars":
      return {
        show,
        type,
        title,
        items: need(itemsOf(item.items).map((i) => ({ label: textOf(i.label), value: formula(i.value, names) })), "bars"),
        max: optionalFormula(item.max, names),
        unit: textOf(item.unit),
      };
    case "diagram": {
      const shapes = readEach(item.shapes, "A shape in a diagram, number", report, (shape) => readShape(shape, names));
      return { show, type, title, width: Math.max(1, numberOf(item.width, 100)), height: Math.max(1, numberOf(item.height, 60)), shapes: need(shapes, "shapes that can be drawn") };
    }
    case "steps":
      return {
        show,
        type,
        title,
        steps: need(
          itemsOf(item.steps).map((s) => ({
            title: textOf(s.title),
            text: rich(s.text, names),
            set: Object.fromEntries(Object.entries(isObject(s.set) ? s.set : {}).filter(([id]) => settable.has(id)).map(([id, value]) => [id, Number(value)]).filter(([, value]) => Number.isFinite(value))),
          })),
          "steps",
        ),
      };
    case "challenge":
      return { show, type, prompt: need(rich(pick(item, "prompt", "text"), names), "text"), goal: formula(item.goal, names), success: rich(item.success, names), hint: textOf(item.hint) };
    case "reveal":
      return { show, type, prompt: need(textOf(pick(item, "prompt", "question")), "question"), answer: need(rich(item.answer, names), "answer") };
    case "example":
    case "worked_example": {
      const steps = listOf(pick(item, "steps", "solution")).map((s) => (isObject(s) ? { title: textOf(s.title), text: rich(s.text, names) } : { title: "", text: rich(s, names) }));
      return {
        show,
        type: "example",
        title,
        problem: need(rich(pick(item, "problem", "prompt", "text"), names), "problem"),
        figure: isObject(item.figure) ? readFigure(item.figure, names, report) : null,
        steps: need(steps.filter((s) => s.title || s.text), "steps"),
        answer: rich(item.answer, names),
      };
    }
    case "table": {
      const columns = need(listOf(item.columns).map(textOf), "columns");
      const rows = listOf(item.rows).filter(Array.isArray).map((row) => columns.map((_, i) => rich(row[i], names)));
      return { show, type, title, columns, rows: need(rows, "rows") };
    }
    case "timeline":
      return { show, type, title, events: need(itemsOf(item.events).map((e) => ({ when: textOf(e.when), title: textOf(e.title), text: textOf(e.text) })), "events") };
    case "scenario":
      return { show, type, title, steps: readScenario(item.steps) };
    case "columns":
      return {
        show,
        type,
        columns: need(
          listOf(item.columns)
            .slice(0, 3)
            // Columns inside columns would be too narrow to use.
            .map((column) => readEach(column, "Something in a column, number", report, (b) => (typeName(b) === "columns" ? need(null, "room inside another column") : readBlock(b, reading))))
            .filter((column) => column.length),
          "columns",
        ),
      };
    default:
      return { show, type: "question", question: readQuestion(isObject(item.question) ? item.question : item, reading.keepId, report) };
  }
}

function readLesson(item: Item, keepId: boolean, report: Reading["report"]): Lesson {
  const title = need(textOf(pick(item, "title", "continues")), "title");
  const variables = readEach(namedItems(item.variables), `Lesson "${title}", variable`, report, readVariable);
  const settable = new Set(variables.map((v) => v.id));
  const { ready, stuck } = inOrder(
    namedItems(item.formulas)
      .map((f) => ({ id: textOf(pick(f, "id", "name")), formula: textOf(pick(f, "formula", "expr", "value")) }))
      .filter((f) => isName(f.id) && !settable.has(f.id)),
    settable,
  );
  for (const f of stuck) report(`Lesson "${title}": formula "${f.id}" uses something that does not exist (${f.formula})`);
  const names = new Set([...settable, ...ready.map((f) => f.id)]);
  const sections = itemsOf(item.sections)
    .map((section, i) => ({
      title: textOf(section.title) || `Part ${i + 1}`,
      blocks: readEach(section.blocks, `Lesson "${title}", "${textOf(section.title) || i + 1}", block`, report, (block) => readBlock(block, { names, settable, keepId, report })),
    }))
    .filter((section) => section.blocks.length);
  const [next, continues] = [textsOf(item.next), textOf(item.continues)];
  const rest = { title, summary: textOf(item.summary), variables, formulas: ready, sections: need(sections, "sections that work"), ...(next.length > 0 && { next }), ...(continues && { continues }) };
  return { id: (keepId && asText(item.id)) || idFor(rest), ...rest };
}

// ---- Whole sets ----

function readMap(value: unknown, report: Reading["report"]): ConceptMap | null {
  if (!isObject(value)) return null;
  const nodes = itemsOf(value.nodes)
    .map((n): Idea => ({
      id: textOf(n.id),
      label: textOf(n.label),
      detail: textOf(n.detail),
      group: textOf(pick(n, "group", "branch")),
      notes: textsOf(n.notes),
      figure: isObject(n.figure) ? readFigure(n.figure, NO_NAMES, (problem) => report(`Map idea "${textOf(n.label)}": ${problem}`)) : null,
    }))
    .filter((n) => n.id && n.label);
  const known = new Set(nodes.map((n) => n.id));
  const links = itemsOf(value.links)
    .map((l) => ({ from: textOf(l.from), to: textOf(l.to), label: textOf(l.label) }))
    .filter((l) => {
      const works = known.has(l.from) && known.has(l.to);
      if (!works) report(`Map link from "${l.from}" to "${l.to}": one of them is not in the map`);
      return works;
    });
  return nodes.length ? { nodes, links } : null;
}

const once = <T extends { id: string }>(items: T[]) => [...new Map(items.map((item) => [item.id, item])).values()];
const fromWalkthrough = (value: unknown): Item[] =>
  isObject(value) ? [{ title: textOf(value.title) || "Walkthrough", sections: [{ title: "Work through it", blocks: [{ type: "scenario", steps: value.steps }] }] }] : [];

/**
 * Reads a study set, from an AI or from storage. What would not work on screen is left out and reported.
 * Ids are only trusted from storage: every AI answer calls its first question "q1".
 */
export function readSet(json: unknown, { isStored = false } = {}): { set: StudySet; problems: string[] } {
  const problems: string[] = [];
  const report = (problem: string) => problems.push(problem);
  const source: Item = Array.isArray(json) ? { questions: json } : isObject(json) ? json : {};
  const lessons = pick(source, "lessons", "lesson") ?? (source.sections ? source : []);
  const withId = <T extends object>(item: Item, rest: T): T & { id: string } => ({ id: (isStored && asText(item.id)) || idFor(rest), ...rest });
  const set: StudySet = {
    questions: once(readEach(source.questions, "Question", report, (q, i) => readQuestion(q, isStored, (problem) => report(`Question ${i + 1}: ${problem}`)))),
    lessons: once(readEach([...listOf(lessons), ...fromWalkthrough(source.walkthrough)], "Lesson", report, (l) => readLesson(l, isStored, report))),
    flashcards: once(
      itemsOf(source.flashcards)
        .map((c): Flashcard => withId(c, { front: textOf(pick(c, "front", "term")), back: textOf(pick(c, "back", "definition")) }))
        .filter((c) => c.front && c.back),
    ),
    notes: once(
      itemsOf(source.notes)
        .map((n): Note => withId(n, { heading: textOf(n.heading), points: textsOf(n.points) }))
        .filter((n) => n.points.length),
    ),
    conceptMap: readMap(pick(source, "conceptMap", "concept_map", "map") ?? (source.nodes ? source : null), report),
  };
  return { set, problems };
}

export const isEmpty = (set: StudySet) => !set.questions.length && !set.lessons.length && !set.flashcards.length && !set.notes.length && !set.conceptMap;

const sameText = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Adds the parts of one lesson to another. Null when both use a name for different things, which would change what a part shows. */
function joinLessons(old: Lesson, more: Lesson): Lesson | null {
  const meanings = (lesson: Lesson) =>
    new Map([...lesson.variables.map((v) => [v.id, JSON.stringify([v.kind, v.min, v.max, v.options.map((o) => o.value)])] as const), ...lesson.formulas.map((f) => [f.id, f.formula.replace(/\s/g, "")] as const)]);
  const known = meanings(old);
  if ([...meanings(more)].some(([id, meaning]) => known.has(id) && known.get(id) !== meaning)) return null;
  const isNew = ({ id }: { id: string }) => !known.has(id);
  const { next: _, ...rest } = old;
  return {
    ...rest,
    variables: [...old.variables, ...more.variables.filter(isNew)],
    formulas: [...old.formulas, ...more.formulas.filter(isNew)],
    sections: [...new Map([...old.sections, ...more.sections].map((s) => [JSON.stringify(s), s])).values()],
    ...(more.next && { next: more.next }),
  };
}
function mergeLessons(old: Lesson[], added: Lesson[]): Lesson[] {
  const lessons = [...old];
  for (const { continues, ...lesson } of added) {
    const index = continues ? lessons.findIndex((l) => sameText(l.title, continues)) : -1;
    const joined = index >= 0 && joinLessons(lessons[index], lesson);
    if (joined) lessons[index] = joined;
    else lessons.push(lesson);
  }
  return once(lessons);
}

/** Adds one set to another. Nothing already there is lost. */
export function mergeSets(old: StudySet, added: StudySet): StudySet {
  const map = added.conceptMap;
  const known = new Set(old.conceptMap?.nodes.map((n) => n.label.toLowerCase()));
  let conceptMap = old.conceptMap ?? map;
  if (old.conceptMap && map) {
    // Two maps may both call a node "a", so the new one's ids are changed. Ideas with the same name become one.
    const ids = new Map(map.nodes.map((n) => [n.id, old.conceptMap?.nodes.find((o) => o.label.toLowerCase() === n.label.toLowerCase())?.id ?? idFor(n)]));
    const links = [...old.conceptMap.links, ...map.links.map((l) => ({ ...l, from: ids.get(l.from) ?? "", to: ids.get(l.to) ?? "" }))];
    conceptMap = {
      nodes: [...old.conceptMap.nodes.map((n) => {
        const more = map.nodes.find((m) => m.label.toLowerCase() === n.label.toLowerCase());
        return more ? { ...n, detail: n.detail || more.detail, group: n.group || more.group, notes: [...new Set([...n.notes, ...more.notes])], figure: n.figure ?? more.figure } : n;
      }), ...map.nodes.filter((n) => !known.has(n.label.toLowerCase())).map((n) => ({ ...n, id: ids.get(n.id) ?? "" }))],
      links: [...new Map(links.map((l) => [JSON.stringify(l), l])).values()],
    };
  }
  return {
    questions: once([...old.questions, ...added.questions]),
    lessons: mergeLessons(old.lessons, added.lessons),
    flashcards: once([...old.flashcards, ...added.flashcards]),
    notes: once([...old.notes, ...added.notes]),
    conceptMap,
  };
}
