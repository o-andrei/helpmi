import { splitDueAt, toDueAt } from "../domain/due";
import type { AssignmentDraft } from "./draft";

/** Where the JSON value that starts at `start` ends, or -1 if it is cut off. */
function endOfJson(raw: string, start: number): number {
  let depth = 0;
  let inString = false;
  for (let i = start; i < raw.length; i++) {
    const c = raw[i];
    if (inString) {
      if (c === "\\") i++;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === "{" || c === "[") depth++;
    else if ((c === "}" || c === "]") && --depth === 0) return i + 1;
  }
  return -1;
}

/** Finds the first JSON object or array in an AI answer, ignoring any text around it. */
export function extractJson(raw: string): unknown {
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] !== "{" && raw[i] !== "[") continue;
    const end = endOfJson(raw, i);
    if (end < 0) continue;
    try {
      return JSON.parse(raw.slice(i, end));
    } catch {
      // Not JSON, just a bracket in the prose. Keep looking.
    }
  }
  throw new Error("The AI's answer could not be read. Try again.");
}

export const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const asText = (value: unknown) => (typeof value === "string" ? value.trim() : "");

/** A real YYYY-MM-DD date, or "". */
export function asDate(value: unknown): string {
  const date = asText(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return "";
  // February 30 parses as March 2, so check that the date survives.
  return splitDueAt(new Date(`${date}T12:00`).getTime() ? toDueAt(date, "12:00") : null).date === date ? date : "";
}

/** A real 24-hour HH:MM time, or "". */
export function asTime(value: unknown): string {
  const time = asText(value);
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(time) ? time : "";
}

export function asWeight(value: unknown): number | null {
  const weight = typeof value === "string" ? Number.parseFloat(value) : value;
  return typeof weight === "number" && weight >= 0 && weight <= 100 ? weight : null;
}

export function toDraft(item: Record<string, unknown>): AssignmentDraft {
  return {
    externalId: null,
    title: asText(item.title),
    description: "",
    dueAt: toDueAt(asDate(item.due_date), asTime(item.due_time)),
    courseHint: asText(item.course) || null,
    weight: asWeight(item.weight),
  };
}

/** Reads assignments from an AI answer. Bad dates and weights are left blank for the user to fill in. */
export function parseAiAssignments(raw: string): AssignmentDraft[] {
  const json = extractJson(raw);
  const list = isObject(json) ? json.assignments : json;
  if (!Array.isArray(list)) throw new Error("The AI's answer could not be read. Try again.");
  return list
    .filter(isObject)
    .map(toDraft)
    .filter((draft) => draft.title);
}
