/** A small formula language for lessons and questions. It reads names and does arithmetic, and can reach nothing else. */
export type Value = number | string;
export type Scope = ReadonlyMap<string, Value>;
export type Formula = (scope: Scope) => Value;

const MAX_LENGTH = 600;
const MAX_DEPTH = 60;

function factorial(n: number): number {
  if (n < 0 || !Number.isInteger(n)) return Number.NaN;
  let result = 1;
  for (let i = 2; i <= Math.min(n, 171); i++) result *= i;
  return result;
}
const FUNCTIONS = new Map<string, (...args: number[]) => number>(
  Object.entries({
    sin: Math.sin,
    cos: Math.cos,
    tan: Math.tan,
    asin: Math.asin,
    acos: Math.acos,
    atan: Math.atan,
    atan2: Math.atan2,
    sqrt: Math.sqrt,
    cbrt: Math.cbrt,
    abs: Math.abs,
    exp: Math.exp,
    ln: Math.log,
    log: Math.log10,
    log10: Math.log10,
    log2: Math.log2,
    min: Math.min,
    max: Math.max,
    floor: Math.floor,
    ceil: Math.ceil,
    sign: Math.sign,
    pow: Math.pow,
    mod: (a, b) => a - b * Math.floor(a / b),
    round: (value, digits = 0) => Math.round(value * 10 ** digits) / 10 ** digits,
    clamp: (value, low, high) => Math.min(Math.max(value, low), high),
    factorial,
    choose: (n, k) => Math.round(factorial(n) / (factorial(k) * factorial(n - k))),
  }),
);
const CONSTANTS = new Map([
  ["pi", Math.PI],
  ["e", Math.E],
]);

const TOKEN = /\s*(?:(\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+)|([A-Za-z_]\w*)|"([^"]*)"|'([^']*)'|(<=|>=|==|!=|&&|\|\||\*\*|[-+*/%^<>!?:(),]))/y;
type Token = { kind: "number" | "name" | "string" | "op" | "end"; text: string };

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  TOKEN.lastIndex = 0;
  const text = source.trimEnd();
  while (TOKEN.lastIndex < text.length) {
    const at = TOKEN.lastIndex;
    const match = TOKEN.exec(text);
    if (!match) throw new Error(`"${text.slice(at).trim()[0]}" is not allowed in a formula`);
    const [, number, name, double, single, op] = match;
    if (number !== undefined) tokens.push({ kind: "number", text: number });
    else if (name === "and" || name === "or" || name === "not") tokens.push({ kind: "op", text: { and: "&&", or: "||", not: "!" }[name] });
    else if (name !== undefined) tokens.push({ kind: "name", text: name });
    else if (op !== undefined) tokens.push({ kind: "op", text: op === "**" ? "^" : op });
    else tokens.push({ kind: "string", text: double ?? single });
  }
  tokens.push({ kind: "end", text: "" });
  return tokens;
}

const toNumber = (value: Value) => (typeof value === "number" ? value : Number.NaN);
export const isTrue = (value: Value) => value !== 0 && value !== "" && !Number.isNaN(value);

/** Loosest first. Every operator here groups to the left. */
const LEVELS = ([
  { "||": (a, b) => (isTrue(a) || isTrue(b) ? 1 : 0) },
  { "&&": (a, b) => (isTrue(a) && isTrue(b) ? 1 : 0) },
  {
    // Slider steps such as 0.1 add up to 0.30000000000000004.
    "==": (a, b) => (a === b || Math.abs(toNumber(a) - toNumber(b)) < 1e-9 ? 1 : 0),
    "!=": (a, b) => (a === b || Math.abs(toNumber(a) - toNumber(b)) < 1e-9 ? 0 : 1),
    "<": (a, b) => (a < b ? 1 : 0),
    ">": (a, b) => (a > b ? 1 : 0),
    "<=": (a, b) => (a <= b ? 1 : 0),
    ">=": (a, b) => (a >= b ? 1 : 0),
  },
  {
    "+": (a, b) => (typeof a === "number" && typeof b === "number" ? a + b : `${a}${b}`),
    "-": (a, b) => toNumber(a) - toNumber(b),
  },
  {
    "*": (a, b) => toNumber(a) * toNumber(b),
    "/": (a, b) => toNumber(a) / toNumber(b),
    "%": (a, b) => toNumber(a) % toNumber(b),
  },
] as Record<string, (a: Value, b: Value) => Value>[]).map((level) => new Map(Object.entries(level)));

/** Checks a formula against the names it may use, and returns a function that works it out. */
export function compile(source: string, names: ReadonlySet<string>): Formula {
  if (source.length > MAX_LENGTH) throw new Error("a formula is too long");
  const tokens = tokenize(source);
  let at = 0;
  let depth = 0;
  const isNext = (text: string) => tokens[at].kind === "op" && tokens[at].text === text;
  const take = (text: string) => isNext(text) && Boolean(++at);
  const need = (text: string) => {
    if (!take(text)) throw new Error(`"${source}" is missing "${text}"`);
  };

  function ternary(): Formula {
    if (++depth > MAX_DEPTH) throw new Error("a formula is nested too deeply");
    const test = binary(0);
    let result = test;
    if (take("?")) {
      const yes = ternary();
      need(":");
      const no = ternary();
      result = (scope) => (isTrue(test(scope)) ? yes(scope) : no(scope));
    }
    depth--;
    return result;
  }
  function binary(level: number): Formula {
    if (level === LEVELS.length) return unary();
    let left = binary(level + 1);
    while (tokens[at].kind === "op") {
      const apply = LEVELS[level].get(tokens[at].text);
      if (!apply) break;
      at++;
      const [a, b] = [left, binary(level + 1)];
      left = (scope) => apply(a(scope), b(scope));
    }
    return left;
  }
  function unary(): Formula {
    if (++depth > MAX_DEPTH) throw new Error("a formula is nested too deeply");
    let result: Formula;
    if (take("-")) {
      const value = unary();
      result = (scope) => -toNumber(value(scope));
    } else if (take("+")) result = unary();
    else if (take("!")) {
      const value = unary();
      result = (scope) => (isTrue(value(scope)) ? 0 : 1);
    } else {
      const base = primary();
      if (take("^")) {
        const power = unary();
        result = (scope) => toNumber(base(scope)) ** toNumber(power(scope));
      } else result = base;
    }
    depth--;
    return result;
  }
  function primary(): Formula {
    const token = tokens[at++];
    if (token.kind === "number") {
      const value = Number(token.text);
      return () => value;
    }
    if (token.kind === "string") return () => token.text;
    if (token.kind === "op" && token.text === "(") {
      const inner = ternary();
      need(")");
      return inner;
    }
    if (token.kind !== "name") throw new Error(`"${source}" is not a complete formula`);
    if (take("(")) {
      const args: Formula[] = [];
      if (!take(")")) {
        do args.push(ternary());
        while (take(","));
        need(")");
      }
      if (token.text === "if" && args.length === 3) return (scope) => (isTrue(args[0](scope)) ? args[1] : args[2])(scope);
      const run = FUNCTIONS.get(token.text);
      if (!run) throw new Error(`there is no function called "${token.text}"`);
      return (scope) => run(...args.map((arg) => toNumber(arg(scope))));
    }
    if (names.has(token.text)) return (scope) => scope.get(token.text) ?? Number.NaN;
    const constant = CONSTANTS.get(token.text);
    if (constant === undefined) throw new Error(`"${token.text}" is not defined`);
    return () => constant;
  }

  const result = ternary();
  if (tokens[at].kind !== "end") throw new Error(`"${source}" could not be read after "${tokens[at - 1].text}"`);
  return result;
}

/** Formulas in an order where each one only needs those before it. The rest use something missing, or each other. */
export function inOrder<T extends { id: string; formula: string }>(formulas: T[], given: Iterable<string>): { ready: T[]; stuck: T[] } {
  const known = new Set(given);
  const ready: T[] = [];
  let stuck = formulas;
  for (;;) {
    const next = stuck.filter((f) => {
      try {
        compile(f.formula, known);
        return true;
      } catch {
        return false;
      }
    });
    if (!next.length) return { ready, stuck };
    for (const f of next) known.add(f.id);
    ready.push(...next);
    stuck = stuck.filter((f) => !next.includes(f));
  }
}

export function formatValue(value: Value, digits?: number): string {
  if (typeof value === "string") return value;
  if (Number.isNaN(value)) return "–";
  if (!Number.isFinite(value)) return value > 0 ? "∞" : "-∞";
  if (digits !== undefined) return value.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const size = Math.abs(value);
  if (size !== 0 && (size >= 1e9 || size < 1e-4)) {
    const [base, power] = value.toExponential(3).split("e");
    return `${Number(base)} × 10^{${Number(power)}}`;
  }
  return value.toLocaleString("en-US", size >= 1000 ? { maximumFractionDigits: 1 } : { maximumSignificantDigits: 4 });
}

/** Text with {{formula}} or {{formula|decimals}} in it. */
export function compileText(text: string, names: ReadonlySet<string>): (scope: Scope) => string {
  // In 2^{{{t}}} the outer braces are the superscript.
  const parts = text.split(/\{\{(?!\{)(.+?)\}\}/g).map((part, i) => {
    if (i % 2 === 0) return () => part;
    const [, source, digits] = /^(.*?)(?:(?<!\|)\|\s*(\d))?\s*$/.exec(part) as RegExpExecArray;
    const formula = compile(source, names);
    return (scope: Scope) => formatValue(formula(scope), digits === undefined ? undefined : Number(digits));
  });
  return (scope) => parts.map((part) => part(scope)).join("");
}

/** Values to work formulas out with. Each formula is compiled once for as long as `compiled` is shared. */
export interface Env {
  names: ReadonlySet<string>;
  scope: Scope;
  compiled: Map<string, (scope: Scope) => Value>;
}
export const makeEnv = (scope: Scope): Env => ({ names: new Set(scope.keys()), scope, compiled: new Map() });
/** The same formulas with other values. */
export const withScope = (env: Env, scope: Scope): Env => ({ ...env, scope });
/** Adds names, for a curve's x or a repeated shape's counter. */
export const withNames = (env: Env, ...names: string[]): Env => ({ names: new Set([...env.names, ...names]), scope: env.scope, compiled: new Map() });

function cached(env: Env, key: string, build: () => (scope: Scope) => Value) {
  let run = env.compiled.get(key);
  if (!run) env.compiled.set(key, (run = build()));
  return run(env.scope);
}
export const calc = (env: Env, formula: string): Value => cached(env, `=${formula}`, () => compile(formula, env.names));
/** A formula's number, or `otherwise` when it has none, such as after dividing by zero. */
export function calcNumber(env: Env, formula: string, otherwise = 0): number {
  const value = calc(env, formula);
  return typeof value === "number" && Number.isFinite(value) ? value : otherwise;
}
export const fill = (env: Env, text: string): string => String(cached(env, text, () => compileText(text, env.names)));
