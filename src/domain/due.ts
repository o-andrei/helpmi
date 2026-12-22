const pad = (n: number) => String(n).padStart(2, "0");
const hasTime = (dueAt: string) => dueAt.includes("T");
export const toLocalDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** "13:05" as "1:05pm". */
export function formatTime(time: string): string {
  const [hour, minute] = time.split(":").map(Number);
  return `${hour % 12 || 12}:${pad(minute)}${hour < 12 ? "am" : "pm"}`;
}

/** The moment something is due. Without a time, that is the end of the local day. */
export function dueInstant(dueAt: string): Date {
  return new Date(hasTime(dueAt) ? dueAt : `${dueAt}T23:59:59.999`);
}

/** The local calendar date as YYYY-MM-DD. */
export function localDateOf(dueAt: string): string {
  return toLocalDate(dueInstant(dueAt));
}

/** "Due Tue 11:59pm" within the next six days, otherwise "Due Jan 20, 11:59pm". */
export function formatDue(dueAt: string | null, now: Date): string {
  if (!dueAt) return "No due date";
  const due = dueInstant(dueAt);
  const inSixDays = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 6);
  const isNear = localDateOf(dueAt) >= toLocalDate(now) && localDateOf(dueAt) <= toLocalDate(inSixDays);
  const day = isNear
    ? due.toLocaleDateString("en-US", { weekday: "short" })
    : due.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  if (!hasTime(dueAt)) return `Due ${day}`;
  const time = formatTime(`${due.getHours()}:${due.getMinutes()}`);
  return `Due ${day}${isNear ? " " : ", "}${time}`;
}

/** "This week" runs until noon on the coming Monday. On a Monday, that is the next one. */
export function endOfThisWeek(now: Date): Date {
  const daysUntilMonday = (8 - now.getDay()) % 7 || 7;
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + daysUntilMonday, 12);
}

export type Bucket = "overdue" | "today" | "thisWeek" | "later" | "noDate";

export function bucketFor(dueAt: string | null, now: Date): Bucket {
  if (!dueAt) return "noDate";
  const due = dueInstant(dueAt);
  if (due < now) return "overdue";
  if (localDateOf(dueAt) === toLocalDate(now)) return "today";
  return due < endOfThisWeek(now) ? "thisWeek" : "later";
}

/** Combines form fields into a stored due_at. */
export function toDueAt(date: string, time: string): string | null {
  if (!date) return null;
  return time ? new Date(`${date}T${time}`).toISOString().replace(/\.\d+Z$/, "Z") : date;
}

/** The reverse of toDueAt, for editing. */
export function splitDueAt(dueAt: string | null): { date: string; time: string } {
  if (!dueAt) return { date: "", time: "" };
  const due = dueInstant(dueAt);
  return { date: localDateOf(dueAt), time: hasTime(dueAt) ? `${pad(due.getHours())}:${pad(due.getMinutes())}` : "" };
}
