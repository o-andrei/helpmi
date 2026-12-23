/** Finds the JSON in an AI answer and reads it, forgiving the usual mistakes: comments, extra commas, loose quotes, a cut-off end. */
export function parseLoose(raw: string): { value: unknown; isCut: boolean } {
  const start = raw.search(/[{[]\s*(?:["'“{[\]}]|\/\/|\/\*|\w+\s*:)/);
  if (start < 0) throw new Error("No study template was found in that text. Paste the AI's whole answer.");
  const text = raw.slice(start);
  let at = 0;
  let isCut = false;

  function skip() {
    for (;;) {
      const gap = /^(?:\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/)/.exec(text.slice(at, at + 2000));
      if (!gap) return;
      at += gap[0].length;
    }
  }
  /** Whether a quote at `index` ends its string, rather than being part of the text. */
  const endsString = (index: number) => {
    const after = text.slice(index + 1, index + 200).trimStart();
    if (after[0] === ",") return /^,\s*(?:$|["'“{[\]}\d\-/]|true\b|false\b|null\b|\w+\s*:)/.test(after);
    return after === "" || ":}]/".includes(after[0]);
  };
  function string(): string {
    const open = text[at++];
    const close = open === "“" ? "”" : open;
    let result = "";
    for (; at < text.length; at++) {
      const c = text[at];
      if (c === "\\") {
        const next = text[++at] ?? "";
        const code = /^u([0-9a-fA-F]{4})/.exec(text.slice(at, at + 5));
        if (code) {
          result += String.fromCharCode(Number.parseInt(code[1], 16));
          at += 4;
        } else result += { n: "\n", t: "\t", r: "", b: "", f: "" }[next] ?? ('"\\/\''.includes(next) ? next : `\\${next}`);
      } else if ((c === close || (open === "“" && c === '"')) && endsString(at)) {
        at++;
        return result;
      } else result += c;
    }
    isCut = true;
    return result;
  }
  function value(depth: number): unknown {
    if (depth > 60) throw new Error("That template is nested too deeply to read.");
    skip();
    const c = text[at];
    if (c === "{") return object(depth);
    if (c === "[") return list(depth);
    if (c === '"' || c === "'" || c === "“") return string();
    const word = /^[^\s,}\]:]+/.exec(text.slice(at, at + 400))?.[0] ?? "";
    at += word.length || 1;
    if (word === "true" || word === "True") return true;
    if (word === "false" || word === "False") return false;
    return word !== "" && Number.isFinite(Number(word)) ? Number(word) : null;
  }
  function list(depth: number): unknown[] {
    const result: unknown[] = [];
    at++;
    for (;;) {
      skip();
      if (at >= text.length) {
        isCut = true;
        return result;
      }
      if (text[at] === "]") {
        at++;
        return result;
      }
      // A wrong closing bracket belongs to whatever is outside this list.
      if (text[at] === "}") return result;
      if (text[at] === ",") at++;
      else result.push(value(depth + 1));
    }
  }
  function object(depth: number): Record<string, unknown> {
    const result: Record<string, unknown> = {};
    at++;
    for (;;) {
      skip();
      if (at >= text.length) {
        isCut = true;
        return result;
      }
      if (text[at] === "}") {
        at++;
        return result;
      }
      if (text[at] === "]") return result;
      if (text[at] === ",") {
        at++;
        continue;
      }
      const key = /["'“]/.test(text[at]) ? string() : (/^[\w$-]+/.exec(text.slice(at, at + 200))?.[0] ?? "");
      if (!key) {
        at++;
        continue;
      }
      if (!/["'”]/.test(text[at - 1])) at += key.length;
      skip();
      if (text[at] === ":") at++;
      if (key !== "__proto__") result[key] = value(depth + 1);
    }
  }

  return { value: value(0), isCut };
}
