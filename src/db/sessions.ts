import type { Db } from "./db";

export interface SessionInput {
  /** Local date. */
  date: string;
  courseId: string | null;
  minutes: number;
  learned: string;
  practiced: string;
}

/** Newest first. */
export function listSessions(db: Db): Promise<(SessionInput & { id: string })[]> {
  return db.select(
    `SELECT id, date, course_id AS courseId, minutes, note AS learned, practiced
     FROM study_sessions WHERE deleted_at IS NULL ORDER BY date DESC, updated_at DESC`,
  );
}

export async function logSession(db: Db, input: SessionInput): Promise<void> {
  const [learned, practiced] = [input.learned.trim(), input.practiced.trim()];
  if (!learned && !practiced) throw new Error("Write what you learned or practiced");
  if (!Number.isInteger(input.minutes) || input.minutes < 0 || input.minutes > 1440) {
    throw new Error("Minutes must be a whole number up to 1440");
  }
  await db.execute(
    "INSERT INTO study_sessions (id, date, course_id, minutes, note, practiced, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    [crypto.randomUUID(), input.date, input.courseId, input.minutes, learned, practiced, new Date().toISOString()],
  );
}

export async function deleteSession(db: Db, id: string): Promise<void> {
  const now = new Date().toISOString();
  await db.execute("UPDATE study_sessions SET deleted_at = ?, updated_at = ? WHERE id = ?", [now, now, id]);
}
