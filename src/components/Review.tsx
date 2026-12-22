import { useState } from "react";
import { useStore } from "../app/store";
import { useTask } from "../app/useTask";
import { saveAssignment } from "../db/assignments";
import type { Course } from "../db/courses";
import type { Db } from "../db/db";
import { saveEvent } from "../db/events";
import { saveExam } from "../db/exams";
import { matchCourse } from "../domain/courseMatch";
import { toDueAt } from "../domain/due";
import type { SmartItem } from "../ingest/smartInsert";
import { CourseSelect } from "./CourseSelect";
import { ScheduleFields } from "./EventForm";
import { Button, Card, Checkbox, ErrorText, Field, fieldClass, Section } from "./ui";

type Row = SmartItem & { id: string; include: boolean; courseId: string | null };

const KINDS = { assignment: "Assignment", exam: "Exam", event: "Weekly event" };

function save(db: Db, row: Row): Promise<unknown> {
  const { title, courseId } = row;
  switch (row.type) {
    case "assignment":
      return saveAssignment(db, { title, courseId, description: "", dueAt: toDueAt(row.date, row.time), weight: row.weight ?? null }, undefined, "ai");
    case "exam":
      return saveExam(db, { name: title, courseId, examDate: row.date || null });
    case "event":
      return saveEvent(db, row);
  }
}

type Props = { items: SmartItem[]; courses: Course[]; onAdded: (count: number, finished: boolean) => void };

/** Lets the user correct and choose what the AI found. Nothing is saved until they confirm. */
export function Review({ items, courses, onAdded }: Props) {
  const { db, changed } = useStore();
  const { busy, error, run } = useTask();
  const [rows, setRows] = useState<Row[]>(() =>
    items.map((item) => ({ ...item, id: crypto.randomUUID(), include: true, courseId: matchCourse(courses, item.course)?.id ?? null })),
  );
  const set = (id: string, patch: object) => setRows((all) => all.map((row) => (row.id === id ? ({ ...row, ...patch } as Row) : row)));
  const chosen = rows.filter((row) => row.include);

  const confirm = () =>
    run(async () => {
      let added = 0;
      try {
        for (const row of chosen) {
          await save(db, row);
          added++;
          // Saved rows leave the list, so trying again after an error cannot add them twice.
          setRows((all) => all.filter((r) => r.id !== row.id));
        }
      } finally {
        if (added) changed();
        if (added) onAdded(added, added === chosen.length);
      }
    });

  if (!rows.length) return null;
  return (
    <Section title="Review extracted items">
      <Card>
        <ul className="divide-y divide-line">
          {rows.map((row) => (
            <li key={row.id} className="flex gap-3 px-4 py-3">
              <span className="mt-3">
                <Checkbox label={`Include ${row.title}`} checked={row.include} onChange={(include) => set(row.id, { include })} />
              </span>
              <div className={`flex min-w-0 flex-1 flex-col gap-3 ${row.include ? "" : "opacity-50"}`}>
                <div className="flex items-center gap-3">
                  <input aria-label="Name" className={`${fieldClass} font-medium`} value={row.title} onChange={(e) => set(row.id, { title: e.target.value })} />
                  <span className="shrink-0 rounded-md bg-accent-soft px-2 py-1 text-[13px] leading-4 font-medium text-accent">{KINDS[row.type]}</span>
                </div>
                <div className="flex gap-3">
                  <Field label="Course">
                    <CourseSelect value={row.courseId} onChange={(courseId) => set(row.id, { courseId })} />
                  </Field>
                  {row.type !== "event" && (
                    <Field label="Date">
                      <input className={fieldClass} type="date" value={row.date} onChange={(e) => set(row.id, { date: e.target.value })} />
                    </Field>
                  )}
                  {row.type === "assignment" && (
                    <Field label="Time">
                      <input className={fieldClass} type="time" value={row.time} onChange={(e) => set(row.id, { time: e.target.value })} />
                    </Field>
                  )}
                </div>
                {row.type === "event" && <ScheduleFields value={row} onChange={(patch) => set(row.id, patch)} />}
              </div>
            </li>
          ))}
        </ul>
      </Card>
      <div className="mt-3 flex items-center justify-end gap-4">
        <ErrorText>{error}</ErrorText>
        <Button kind="primary" disabled={busy || !chosen.length} onClick={confirm}>
          Add {chosen.length === 1 ? "this" : "these"} {chosen.length}
        </Button>
      </div>
    </Section>
  );
}
