import type { Db } from "./db";

export interface CourseInput {
  name: string;
  code: string;
  color: string;
  term: string;
}
export interface Course extends CourseInput {
  id: string;
  updatedAt: string;
}

const SELECT = "SELECT id, name, code, color, term, updated_at AS updatedAt FROM courses WHERE deleted_at IS NULL";

export function listCourses(db: Db): Promise<Course[]> {
  return db.select<Course>(`${SELECT} ORDER BY code, name`);
}

export async function saveCourse(db: Db, input: CourseInput, id?: string): Promise<Course> {
  const name = input.name.trim();
  if (!name) throw new Error("Course name is required");
  const values = [name, input.code.trim(), input.color, input.term.trim(), new Date().toISOString()];
  const savedId = id ?? crypto.randomUUID();
  if (id) {
    await db.execute(
      "UPDATE courses SET name = ?, code = ?, color = ?, term = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL",
      [...values, id],
    );
  } else {
    await db.execute("INSERT INTO courses (name, code, color, term, updated_at, id) VALUES (?, ?, ?, ?, ?, ?)", [
      ...values,
      savedId,
    ]);
  }
  const [saved] = await db.select<Course>(`${SELECT} AND id = ?`, [savedId]);
  if (!saved) throw new Error("Course not found");
  return saved;
}

/** Its assignments stay, and are listed without a course. */
export async function deleteCourse(db: Db, id: string): Promise<void> {
  const now = new Date().toISOString();
  await db.execute("UPDATE courses SET deleted_at = ?, updated_at = ? WHERE id = ?", [now, now, id]);
}
