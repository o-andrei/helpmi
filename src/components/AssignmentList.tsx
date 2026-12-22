import { useState } from "react";
import { useStore } from "../app/store";
import { type Assignment, setStatus } from "../db/assignments";
import type { Course } from "../db/courses";
import { bucketFor, formatDue } from "../domain/due";
import { EditAssignment } from "./AssignmentForm";
import { Card, Checkbox, Dot } from "./ui";

/** Rows to tick or open. Pass `courses` to show each row's course, as Today does. */
export function AssignmentList({ items, courses }: { items: Assignment[]; courses?: Course[] }) {
  const { db, changed } = useStore();
  const [editing, setEditing] = useState<Assignment>();
  const now = new Date();

  async function tick(item: Assignment, done: boolean) {
    await setStatus(db, item.id, done ? "done" : "todo");
    changed();
  }

  return (
    <Card>
      <ul className="divide-y divide-line">
        {items.map((item) => {
          const done = item.status === "done";
          const overdue = !done && bucketFor(item.dueAt, now) === "overdue";
          const course = courses?.find((c) => c.id === item.courseId);
          const due = <span className={overdue ? "font-medium text-danger" : ""}>{done ? "Done" : formatDue(item.dueAt, now)}</span>;
          return (
            <li key={item.id} className="flex items-center gap-3 px-4 py-3">
              <Checkbox label={item.title} checked={done} onChange={(on) => tick(item, on)} />
              {courses && <Dot color={course?.color} size={10} />}
              <button type="button" onClick={() => setEditing(item)} className="min-w-0 flex-1 rounded text-left focus-visible:outline-2 focus-visible:outline-accent">
                <span className={`block truncate text-[15px] leading-[22px] font-medium ${done ? "text-muted line-through" : ""}`}>{item.title}</span>
                {courses && (
                  <span className="block text-[13px] text-muted">
                    {course && `${course.code || course.name} · `}
                    {due}
                  </span>
                )}
              </button>
              {!courses && <span className="text-sm text-muted">{due}</span>}
              {item.weight !== null && <span className="rounded-md bg-canvas px-2 py-1 text-[13px] leading-4 font-medium text-muted">{item.weight}%</span>}
            </li>
          );
        })}
      </ul>
      {editing && <EditAssignment assignment={editing} onClose={() => setEditing(undefined)} />}
    </Card>
  );
}
