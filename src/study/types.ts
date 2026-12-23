/** A formula in the language of expr.ts. Kept as text so it can be saved, and checked when it is read. */
export type FormulaText = string;
/** Text that may have {{formula}} in it. */
export type RichText = string;

/** A number that is drawn at random each time a question is shown. */
export interface Drawn {
  id: string;
  min: number;
  max: number;
  step: number;
}

interface QuestionBase {
  id: string;
  prompt: string;
  topic: string;
  /** 1 is a warm-up, 3 is exam level or harder. */
  difficulty: 1 | 2 | 3;
  hints: string[];
  explanation: string;
  /** A worked solution, one step each. */
  solution: string[];
  figure: Block | null;
  /** For a choice: other wordings that are right when it is asked without the choices. */
  typed?: string[];
  /** For a number, text or blank: mistakes to offer when it is asked with choices. Formulas for a number. */
  wrong?: string[];
}
export type Question = QuestionBase &
  (
    | { type: "choice"; choices: string[]; answers: number[] }
    | { type: "number"; answer: string; tolerance: number | null; unit: string; variables: Drawn[] }
    | { type: "text"; accept: string[] }
    /** The prompt holds the blanks, as [[answer]] or [[answer|also right]]. */
    | { type: "blanks" }
    | { type: "order"; items: string[] }
    | { type: "match"; pairs: [string, string][] }
    | { type: "sort"; groups: string[]; items: { text: string; group: number }[] }
    /** The student compares their answer with a model one. */
    | { type: "open"; model: string; points: string[] }
  );
export type QuestionType = Question["type"];
export type QuestionOf<T extends QuestionType> = Extract<Question, { type: T }>;

export interface Variable {
  id: string;
  label: string;
  kind: "slider" | "toggle" | "choice";
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  options: { label: string; value: number }[];
  /** Shows a button that runs it from min to max, for things that change over time. */
  canPlay: boolean;
}

export const TONES = ["ink", "muted", "accent", "blue", "green", "amber", "red", "purple", "teal", "none"] as const;
export type Tone = (typeof TONES)[number];

export type ShapeKind = "rect" | "circle" | "ellipse" | "line" | "arrow" | "polygon" | "polyline" | "text";
export interface Shape {
  kind: ShapeKind;
  /** Position and size, by name: x, y, w, h, r, rx, ry, x1, y1, x2, y2, size, width, rotate, opacity. */
  numbers: Record<string, FormulaText>;
  points: [FormulaText, FormulaText][];
  text: RichText | null;
  fill: Tone;
  stroke: Tone;
  isDashed: boolean;
  /** Clicking the shape shows this. */
  label: string;
  info: RichText | null;
  show: FormulaText | null;
  /** Draws the shape once for each value of a counter that starts at 0. */
  repeat: { id: string; count: FormulaText } | null;
}

export interface ScenarioStep {
  id: string;
  text: string;
  options: { label: string; feedback: string; next: string | null }[];
}

export type Block = { show: FormulaText | null } & (
  | { type: "text"; text: RichText }
  | { type: "callout"; tone: "key" | "warning" | "example"; title: string; text: RichText }
  | { type: "controls"; variables: string[] }
  | { type: "readout"; items: { label: string; value: RichText }[] }
  | { type: "plot"; title: string; xLabel: string; yLabel: string; min: FormulaText; max: FormulaText; yMin: FormulaText | null; yMax: FormulaText | null; curves: { label: string; y: FormulaText; tone: Tone }[]; points: { label: string; x: FormulaText; y: FormulaText }[] }
  | { type: "bars"; title: string; items: { label: string; value: FormulaText }[]; max: FormulaText | null; unit: string }
  | { type: "diagram"; title: string; width: number; height: number; shapes: Shape[] }
  | { type: "steps"; title: string; steps: { title: string; text: RichText; set: Record<string, number> }[] }
  | { type: "challenge"; prompt: RichText; goal: FormulaText; success: RichText; hint: string }
  | { type: "reveal"; prompt: string; answer: RichText }
  /** A worked problem, shown one step at a time. */
  | { type: "example"; title: string; problem: RichText; figure: Block | null; steps: { title: string; text: RichText }[]; answer: RichText }
  | { type: "table"; title: string; columns: string[]; rows: RichText[][] }
  | { type: "timeline"; title: string; events: { when: string; title: string; text: string }[] }
  | { type: "scenario"; title: string; steps: ScenarioStep[] }
  | { type: "question"; question: Question }
  | { type: "columns"; columns: Block[][] }
);

export type BlockOf<T extends Block["type"]> = Extract<Block, { type: T }>;

export interface Lesson {
  id: string;
  title: string;
  summary: string;
  variables: Variable[];
  /** In an order where each only needs those before it. */
  formulas: { id: string; formula: FormulaText }[];
  sections: { title: string; blocks: Block[] }[];
  /** Parts the AI still has to write. */
  next?: string[];
  /** The title of the lesson this adds parts to. Gone once it has joined it. */
  continues?: string;
}

export interface Flashcard {
  id: string;
  front: string;
  back: string;
}
export interface Note {
  id: string;
  heading: string;
  points: string[];
}
export interface Idea {
  id: string;
  label: string;
  detail: string;
  /** The branch it belongs to. The main idea has none. */
  group: string;
  /** Worth knowing: surprises, mix-ups, ways to remember it. */
  notes: string[];
  figure: Block | null;
}
export interface ConceptMap {
  nodes: Idea[];
  links: { from: string; to: string; label: string }[];
}

export interface StudySet {
  questions: Question[];
  lessons: Lesson[];
  flashcards: Flashcard[];
  notes: Note[];
  conceptMap: ConceptMap | null;
}
export const EMPTY_SET: StudySet = { questions: [], lessons: [], flashcards: [], notes: [], conceptMap: null };
