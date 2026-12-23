import type { Recurrence } from "../domain/recurrence";
import type { Db } from "./db";

export interface EventInput extends Recurrence {
  courseId: string | null;
  title: string;
  endTime: string;
  /** Has no times. Stored as empty ones, which sort before the rest of the day. */
  isAllDay?: boolean;
  notes?: string;
}
export interface RecurringEvent extends EventInput {
  id: string;
  skippedDates: string[];
  notes: string;
}

export async function listEvents(db: Db): Promise<RecurringEvent[]> {
  const rows = await db.select<Omit<RecurringEvent, "days" | "skippedDates" | "isAllDay"> & { days: string; skippedDates: string | null }>(`
    SELECT e.id, c.id AS courseId, e.title, e.days, e.start_time AS startTime, e.end_time AS endTime,
           e.start_date AS startDate, e.end_date AS endDate, e.skipped_dates AS skippedDates, COALESCE(e.notes, '') AS notes
    FROM recurring_events e LEFT JOIN courses c ON c.id = e.course_id AND c.deleted_at IS NULL
    WHERE e.deleted_at IS NULL ORDER BY e.start_time, e.title`);
  return rows.map((row) => ({ ...row, isAllDay: !row.startTime, days: row.days.split(",").map(Number), skippedDates: row.skippedDates?.split(",") ?? [] }));
}

/** Leaves skipped dates as they are. */
export async function saveEvent(db: Db, input: EventInput, id: string = crypto.randomUUID()): Promise<string> {
  const title = input.title.trim();
  if (!title) throw new Error("Title is required");
  if (!input.days.length) throw new Error("Choose at least one day");
  const [startTime, endTime] = input.isAllDay ? ["", ""] : [input.startTime, input.endTime];
  if (!input.isAllDay && (!startTime || !endTime)) throw new Error("Add a start and end time, or tick All day");
  if (!input.isAllDay && endTime <= startTime) throw new Error("The end time must be after the start time");
  if (!input.startDate || !input.endDate) throw new Error("Add a first and last date");
  if (input.endDate < input.startDate) throw new Error("The last date must not be before the first date");
  await db.execute(
    `INSERT INTO recurring_events (id, course_id, title, days, start_time, end_time, start_date, end_date, notes, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET course_id = excluded.course_id, title = excluded.title, days = excluded.days,
       start_time = excluded.start_time, end_time = excluded.end_time, start_date = excluded.start_date,
       end_date = excluded.end_date, notes = excluded.notes, updated_at = excluded.updated_at`,
    [id, input.courseId, title, input.days.join(","), startTime, endTime, input.startDate, input.endDate, input.notes?.trim() ?? "", new Date().toISOString()],
  );
  return id;
}

export async function setSkippedDates(db: Db, id: string, dates: string[]): Promise<void> {
  const value = [...new Set(dates)].sort().join(",") || null;
  await db.execute("UPDATE recurring_events SET skipped_dates = ?, updated_at = ? WHERE id = ?", [value, new Date().toISOString(), id]);
}

export async function deleteEvent(db: Db, id: string): Promise<void> {
  const now = new Date().toISOString();
  await db.execute("UPDATE recurring_events SET deleted_at = ?, updated_at = ? WHERE id = ?", [now, now, id]);
}
