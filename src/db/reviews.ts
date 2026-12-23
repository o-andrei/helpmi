import { toLocalDate } from "../domain/due";
import { type Grade, nextReview, type Plan, planFor, type Review } from "../study/schedule";
import type { Db } from "./db";
import { type Exam, getStudySet, listExams } from "./exams";

interface Row {
  itemId: string;
  examId: string;
  due: string;
  state: string;
  right: number;
  wrong: number;
}
const COLUMNS = "exam_id AS examId, item_id AS itemId, due, state, right_count AS right, wrong_count AS wrong";
const toReview = (row: Row): Review => ({ ...row, state: JSON.parse(row.state) as Review["state"] });

export async function listReviews(db: Db): Promise<Review[]> {
  return (await db.select<Row>(`SELECT ${COLUMNS} FROM study_reviews WHERE deleted_at IS NULL`)).map(toReview);
}

/** Records one answer and decides when the item comes back. */
export async function recordReview(db: Db, examId: string, itemId: string, grade: Grade, now: Date): Promise<void> {
  const id = `${examId}:${itemId}`;
  const [row] = await db.select<Row>(`SELECT ${COLUMNS} FROM study_reviews WHERE id = ? AND deleted_at IS NULL`, [id]);
  const { due, state } = nextReview(row ? toReview(row).state : null, grade, now);
  const isRight = Number(grade !== "again");
  await db.execute(
    `INSERT INTO study_reviews (id, exam_id, item_id, due, state, right_count, wrong_count, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET due = excluded.due, state = excluded.state, updated_at = excluded.updated_at, deleted_at = NULL,
       right_count = right_count + excluded.right_count, wrong_count = wrong_count + excluded.wrong_count`,
    [id, examId, itemId, due, JSON.stringify(state), isRight, 1 - isRight, now.toISOString()],
  );
}

export type ExamPlan = { exam: Exam } & Plan<{ id: string }>;
/** What there is to study today, for every set that has not had its exam yet. */
export async function listPlans(db: Db, now: Date): Promise<ExamPlan[]> {
  const today = toLocalDate(now);
  const reviews = await listReviews(db);
  const plans: ExamPlan[] = [];
  for (const exam of await listExams(db)) {
    if (exam.examDate && exam.examDate < today) continue;
    const { questions, flashcards } = await getStudySet(db, exam.id);
    const seen = new Map(reviews.filter((r) => r.examId === exam.id).map((r) => [r.itemId, r]));
    const plan = [questions, flashcards].map((items) => planFor<{ id: string }>(items, seen, exam.examDate, now));
    plans.push({ exam, due: plan.flatMap((p) => p.due), fresh: plan.flatMap((p) => p.fresh), daysLeft: plan[0].daysLeft });
  }
  return plans.filter((p) => p.due.length + p.fresh.length > 0);
}
