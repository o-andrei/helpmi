import { asDate, asText, asTime, extractJson, isObject } from "./aiJson";

interface Named {
  title: string;
  course: string;
}
export type SmartItem =
  | (Named & { type: "assignment"; date: string; time: string; weight?: number | null })
  | (Named & { type: "exam"; date: string })
  | (Named & { type: "event"; days: number[]; startTime: string; endTime: string; startDate: string; endDate: string });

const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

function asDays(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  const days = value.map((day) => WEEKDAYS.indexOf(asText(day).slice(0, 3).toLowerCase())).filter((day) => day >= 0);
  return [...new Set(days)].sort();
}

function readItem(item: Record<string, unknown>): SmartItem[] {
  const named = { title: asText(item.title), course: asText(item.course) };
  if (!named.title) return [];
  switch (item.type) {
    case "assignment":
      return [{ type: "assignment", ...named, date: asDate(item.due_date), time: asTime(item.due_time) }];
    case "exam":
      return [{ type: "exam", ...named, date: asDate(item.date) }];
    case "event":
      return [
        {
          type: "event",
          ...named,
          days: asDays(item.days),
          startTime: asTime(item.start_time),
          endTime: asTime(item.end_time),
          startDate: asDate(item.start_date),
          endDate: asDate(item.end_date),
        },
      ];
    default:
      return [];
  }
}

/** Reads a mix of assignments, exams and recurring events from an AI answer. */
export function parseSmartItems(raw: string): SmartItem[] {
  const json = extractJson(raw);
  const list = isObject(json) ? json.items : json;
  if (!Array.isArray(list)) throw new Error("The AI's answer could not be read. Try again.");
  return list.filter(isObject).flatMap(readItem);
}
