import { listCourses } from "../db/courses";
import type { Db } from "../db/db";
import { matchCourse } from "../domain/courseMatch";
import type { AssignmentDraft } from "./draft";

export interface SyncResult {
  created: number;
  updated: number;
  unchanged: number;
}

// The source owns title, description and due date. Status, weight and a chosen course are the user's.
// Deleted rows never match, so a deleted item does not come back.
const UPSERT = `
  INSERT INTO assignments (id, course_id, title, description, due_at, weight, source, external_id, updated_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT (source, external_id) DO UPDATE SET
    title = excluded.title,
    description = excluded.description,
    due_at = excluded.due_at,
    course_id = COALESCE(assignments.course_id, excluded.course_id),
    updated_at = excluded.updated_at
  WHERE assignments.deleted_at IS NULL AND (
    assignments.title IS NOT excluded.title
    OR assignments.description IS NOT excluded.description
    OR assignments.due_at IS NOT excluded.due_at
    OR (assignments.course_id IS NULL AND excluded.course_id IS NOT NULL)
  )
  RETURNING id`;

/** Saves drafts, matching earlier imports by external id. Running it twice changes nothing. */
export async function applyDrafts(db: Db, source: "canvas" | "ai", drafts: AssignmentDraft[]): Promise<SyncResult> {
  const courses = await listCourses(db);
  const now = new Date().toISOString();
  const result: SyncResult = { created: 0, updated: 0, unchanged: 0 };
  for (const draft of drafts) {
    const id = crypto.randomUUID();
    const courseId = matchCourse(courses, draft.courseHint)?.id ?? null;
    const [written] = await db.select<{ id: string }>(UPSERT, [
      id, courseId, draft.title, draft.description, draft.dueAt, draft.weight, source, draft.externalId, now,
    ]);
    if (!written) result.unchanged++;
    else if (written.id === id) result.created++;
    else result.updated++;
  }
  return result;
}
