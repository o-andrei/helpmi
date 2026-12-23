import { Fragment } from "react";
import { type Env, fill, makeEnv } from "../../study/expr";

export const NO_VALUES = makeEnv(new Map());
const MARK = /(\*\*.+?\*\*|`[^`]+`|[_^]\{[^}]+\})/g;

/** Text with **bold**, `code`, H_{2}O, x^{2} and, with values, {{formulas}}. It becomes elements, never HTML. */
export function Rich({ text, env }: { text: string; env?: Env }) {
  const parts = (env ? fill(env, text) : text).split(MARK);
  return parts.map((part, i) => {
    if (i % 2 === 0) return <Fragment key={i}>{part}</Fragment>;
    if (part.startsWith("**")) return <strong key={i} className="font-semibold">{part.slice(2, -2)}</strong>;
    if (part.startsWith("`")) return <code key={i} className="rounded bg-canvas px-1 font-mono text-[0.92em]">{part.slice(1, -1)}</code>;
    return part[0] === "_" ? <sub key={i}>{part.slice(2, -1)}</sub> : <sup key={i}>{part.slice(2, -1)}</sup>;
  });
}
