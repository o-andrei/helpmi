import type { Material, StudySet } from "../ai/studySet";
import type { Db } from "./db";

export interface ExamInput {
  name: string;
  courseId: string | null;
  /** Local date. */
  examDate: string | null;
}
export interface Exam extends ExamInput {
  id: string;
  sources: number;
  /** Null until a study set exists. */
  flashcards: number | null;
}

/** Soonest first, undated last. */
export function listExams(db: Db): Promise<Exam[]> {
  return db.select<Exam>(`
    SELECT e.id, e.name, c.id AS courseId, e.exam_date AS examDate,
           (SELECT COUNT(*) FROM exam_materials m WHERE m.exam_id = e.id AND m.deleted_at IS NULL) AS sources,
           (SELECT json_array_length(s.content, '$.flashcards') FROM study_sets s WHERE s.id = e.id) AS flashcards
    FROM exams e LEFT JOIN courses c ON c.id = e.course_id AND c.deleted_at IS NULL
    WHERE e.deleted_at IS NULL
    ORDER BY e.exam_date IS NULL, e.exam_date, e.name`);
}

export async function saveExam(db: Db, input: ExamInput, id: string = crypto.randomUUID()): Promise<string> {
  const name = input.name.trim();
  if (!name) throw new Error("Exam name is required");
  await db.execute(
    `INSERT INTO exams (id, name, course_id, exam_date, updated_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET name = excluded.name, course_id = excluded.course_id,
       exam_date = excluded.exam_date, updated_at = excluded.updated_at`,
    [id, name, input.courseId, input.examDate, new Date().toISOString()],
  );
  return id;
}

export async function deleteExam(db: Db, id: string): Promise<void> {
  const now = new Date().toISOString();
  await db.execute("UPDATE exams SET deleted_at = ?, updated_at = ? WHERE id = ?", [now, now, id]);
}

export function listMaterials(db: Db, examId: string): Promise<(Material & { id: string })[]> {
  return db.select("SELECT id, bucket, name, text FROM exam_materials WHERE exam_id = ? AND deleted_at IS NULL ORDER BY rowid", [examId]);
}

export async function addMaterial(db: Db, examId: string, material: Material): Promise<void> {
  await db.execute("INSERT INTO exam_materials (id, exam_id, bucket, name, text, updated_at) VALUES (?, ?, ?, ?, ?, ?)", [
    crypto.randomUUID(),
    examId,
    material.bucket,
    material.name,
    material.text,
    new Date().toISOString(),
  ]);
}

export async function deleteMaterial(db: Db, id: string): Promise<void> {
  const now = new Date().toISOString();
  await db.execute("UPDATE exam_materials SET deleted_at = ?, updated_at = ? WHERE id = ?", [now, now, id]);
}

export async function getStudySet(db: Db, examId: string): Promise<StudySet | null> {
  const [row] = await db.select<{ content: string }>("SELECT content FROM study_sets WHERE id = ? AND deleted_at IS NULL", [examId]);
  return row ? (JSON.parse(row.content) as StudySet) : null;
}

/** Replaces the exam's previous study set. */
export async function saveStudySet(db: Db, examId: string, set: StudySet): Promise<void> {
  await db.execute(
    `INSERT INTO study_sets (id, content, updated_at) VALUES (?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET content = excluded.content, updated_at = excluded.updated_at, deleted_at = NULL`,
    [examId, JSON.stringify(set), new Date().toISOString()],
  );
}
