export type Period = "AM" | "PM";
export interface TimeEntry {
  hour: number;
  minute: number;
  /** Set when the text itself says so: "3p", "09:00" or "15:30". */
  period: Period | null;
}

/** Reads a typed time: "3", "330", "3:30", "3p", "3:30 am" or "15:30". Null when it is not one. */
export function readTime(text: string): TimeEntry | null {
  const match = /^(\d{1,2}?)(?:[:.]?(\d{2})|[:.](\d?))?\s*([ap])?\.?(?:m\.?)?$/i.exec(text.trim());
  if (!match) return null;
  const [, hours, minutes, unfinished, letter] = match;
  const hour = Number(hours);
  const minute = Number(minutes ?? unfinished ?? 0);
  if (hour > 23 || minute > 59) return null;
  const said = letter && hour >= 1 && hour <= 12 ? (letter.toLowerCase() === "a" ? "AM" : "PM") : null;
  const isFullDay = hour === 0 || hour > 12 || (hours.length === 2 && hours[0] === "0");
  return { hour: hour % 12 || 12, minute, period: said ?? (isFullDay ? (hour < 12 ? "AM" : "PM") : null) };
}

/** As stored, "15:30". */
export const toClock = ({ hour, minute }: TimeEntry, period: Period): string =>
  `${String((hour % 12) + (period === "PM" ? 12 : 0)).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;

/** PM, unless AM already comes after `after`: a class from 9 AM that ends at 10 ends in the morning. */
export function likelyPeriod(entry: TimeEntry, after = ""): Period {
  return after && toClock(entry, "AM") > after ? "AM" : "PM";
}

/** "15:30" as the text and period to show. */
export function splitClock(time: string): { text: string; period: Period } {
  if (!time) return { text: "", period: "PM" };
  const [hour, minute] = time.split(":").map(Number);
  return { text: `${hour % 12 || 12}:${String(minute).padStart(2, "0")}`, period: hour < 12 ? "AM" : "PM" };
}
