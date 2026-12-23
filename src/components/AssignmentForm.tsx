import { type FormEvent, useState } from "react";
import { messageOf } from "../app/ErrorBoundary";
import { useQuery, useStore } from "../app/store";
import { type Assignment, deleteAssignment, saveAssignment } from "../db/assignments";
import { listCourses } from "../db/courses";
import { splitDueAt, toDueAt } from "../domain/due";
import { TimeField } from "./TimeField";
import { Button, Dialog, ErrorText, Field, fieldClass } from "./ui";

type Props = {
  assignment?: Assignment;
  /** The due date to start a new assignment with. */
  date?: string;
  onSaved: (saved: Assignment) => void;
  onCancel?: () => void;
  onDeleted?: () => void;
};

export function AssignmentForm({ assignment, date, onSaved, onCancel, onDeleted }: Props) {
  const { db, changed } = useStore();
  const courses = useQuery(listCourses) ?? [];
  const [form, setForm] = useState({
    title: assignment?.title ?? "",
    description: assignment?.description ?? "",
    courseId: assignment?.courseId ?? "",
    weight: assignment?.weight?.toString() ?? "",
    ...splitDueAt(assignment?.dueAt ?? date ?? null),
  });
  const [error, setError] = useState("");
  const set = (patch: Partial<typeof form>) => setForm({ ...form, ...patch });

  async function submit(event: FormEvent) {
    event.preventDefault();
    try {
      const saved = await saveAssignment(
        db,
        {
          title: form.title,
          description: form.description,
          courseId: form.courseId || null,
          dueAt: toDueAt(form.date, form.time),
          weight: form.weight ? Number(form.weight) : null,
        },
        assignment?.id,
      );
      setError("");
      if (!assignment) set({ title: "", description: "", weight: "" });
      changed();
      onSaved(saved);
    } catch (e) {
      setError(messageOf(e));
    }
  }

  async function remove(id: string) {
    await deleteAssignment(db, id);
    changed();
    onDeleted?.();
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <Field label="Title">
        <input className={fieldClass} value={form.title} onChange={(e) => set({ title: e.target.value })} />
      </Field>
      <div className="flex gap-4">
        <Field label="Course">
          <select className={fieldClass} value={form.courseId} onChange={(e) => set({ courseId: e.target.value })}>
            <option value="">No course</option>
            {courses.map((course) => (
              <option key={course.id} value={course.id}>
                {course.code || course.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Weight (%)">
          <input className={fieldClass} type="number" min="0" max="100" step="any" value={form.weight} onChange={(e) => set({ weight: e.target.value })} />
        </Field>
      </div>
      <div className="flex gap-4">
        <Field label="Due date">
          <input className={fieldClass} type="date" value={form.date} onChange={(e) => set({ date: e.target.value })} />
        </Field>
        <Field label="Due time (optional)">
          <TimeField label="Due time (optional)" value={form.time} onChange={(time) => set({ time })} />
        </Field>
      </div>
      <Field label="Notes">
        <textarea className={fieldClass} rows={3} value={form.description} onChange={(e) => set({ description: e.target.value })} />
      </Field>
      <ErrorText>{error}</ErrorText>
      <div className="flex justify-end gap-3">
        {assignment && (
          <Button kind="danger" className="mr-auto" onClick={() => remove(assignment.id)}>
            Delete
          </Button>
        )}
        {onCancel && <Button onClick={onCancel}>Cancel</Button>}
        <Button kind="primary" type="submit">
          {assignment ? "Save" : "Add assignment"}
        </Button>
      </div>
    </form>
  );
}

export function EditAssignment({ assignment, onClose }: { assignment: Assignment; onClose: () => void }) {
  return (
    <Dialog title="Edit assignment" onClose={onClose}>
      <AssignmentForm assignment={assignment} onSaved={onClose} onCancel={onClose} onDeleted={onClose} />
    </Dialog>
  );
}
