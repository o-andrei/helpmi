import { dueInstant } from "../domain/due";
import type { Db } from "./db";

export type Status = "todo" | "doing" | "done";

export interface AssignmentInput {
  courseId: string | null;
  title: string;
  description: string;
  dueAt: string | null;
  weight: number | null;
}
export interface Assignment extends AssignmentInput {
  id: string;
  status: Status;
  source: "canvas" | "ai" | "manual";
  externalId: string | null;
  updatedAt: string;
}

// Joining only live courses makes a deleted course read as no course.
const SELECT = `
  SELECT a.id, c.id AS courseId, a.title, a.description, a.due_at AS dueAt, a.weight,
         a.status, a.source, a.external_id AS externalId, a.updated_at AS updatedAt
  FROM assignments a
  LEFT JOIN courses c ON c.id = a.course_id AND c.deleted_at IS NULL
  WHERE a.deleted_at IS NULL`;

const dueOrder = (a: Assignment) => (a.dueAt ? dueInstant(a.dueAt).getTime() : Number.MAX_VALUE);

/** Soonest first, undated last. */
export async function listAssignments(db: Db, filter: { courseId?: string } = {}): Promise<Assignment[]> {
  const rows = filter.courseId
    ? await db.select<Assignment>(`${SELECT} AND c.id = ?`, [filter.courseId])
    : await db.select<Assignment>(SELECT);
  return rows.sort((a, b) => dueOrder(a) - dueOrder(b));
}

export async function saveAssignment(db: Db, input: AssignmentInput, id?: string, source: Assignment["source"] = "manual"): Promise<Assignment> {
  const title = input.title.trim();
  if (!title) throw new Error("Title is required");
  const values = [input.courseId, title, input.description, input.dueAt, input.weight, new Date().toISOString()];
  const savedId = id ?? crypto.randomUUID();
  if (id) {
    await db.execute(
      `UPDATE assignments SET course_id = ?, title = ?, description = ?, due_at = ?, weight = ?, updated_at = ?
       WHERE id = ? AND deleted_at IS NULL`,
      [...values, id],
    );
  } else {
    await db.execute(
      `INSERT INTO assignments (course_id, title, description, due_at, weight, updated_at, id, source)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [...values, savedId, source],
    );
  }
  const [saved] = await db.select<Assignment>(`${SELECT} AND a.id = ?`, [savedId]);
  if (!saved) throw new Error("Assignment not found");
  return saved;
}

export async function setStatus(db: Db, id: string, status: Status): Promise<void> {
  await db.execute("UPDATE assignments SET status = ?, updated_at = ? WHERE id = ?", [
    status,
    new Date().toISOString(),
    id,
  ]);
}

export async function deleteAssignment(db: Db, id: string): Promise<void> {
  const now = new Date().toISOString();
  await db.execute("UPDATE assignments SET deleted_at = ?, updated_at = ? WHERE id = ?", [now, now, id]);
}
