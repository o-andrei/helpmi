import { type FormEvent, useState } from "react";
import { messageOf } from "../app/ErrorBoundary";
import { useStore } from "../app/store";
import { type Course, deleteCourse, saveCourse } from "../db/courses";
import { Button, Dialog, ErrorText, Field, fieldClass } from "./ui";

export const COLORS = [
  ["#3b82f6", "Blue"],
  ["#8b5cf6", "Purple"],
  ["#10b981", "Green"],
  ["#f59e0b", "Amber"],
  ["#ef4444", "Red"],
  ["#ec4899", "Pink"],
  ["#14b8a6", "Teal"],
] as const;

type Props = { course?: Course; term?: string; onClose: () => void; onDeleted?: () => void };

export function CourseForm({ course, term = "", onClose, onDeleted }: Props) {
  const { db, changed } = useStore();
  const [form, setForm] = useState(course ?? { name: "", code: "", color: COLORS[0][0] as string, term });
  const [error, setError] = useState("");
  const set = (patch: Partial<typeof form>) => setForm({ ...form, ...patch });

  async function submit(event: FormEvent) {
    event.preventDefault();
    try {
      await saveCourse(db, form, course?.id);
      changed();
      onClose();
    } catch (e) {
      setError(messageOf(e));
    }
  }

  async function remove(id: string) {
    await deleteCourse(db, id);
    onDeleted?.();
    changed();
  }

  return (
    <Dialog title={course ? "Edit course" : "New course"} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Field label="Name">
          <input className={fieldClass} value={form.name} onChange={(e) => set({ name: e.target.value })} />
        </Field>
        <div className="flex gap-4">
          <Field label="Code">
            <input className={fieldClass} placeholder="BIO 101" value={form.code} onChange={(e) => set({ code: e.target.value })} />
          </Field>
          <Field label="Term">
            <input className={fieldClass} placeholder="Term 1" value={form.term} onChange={(e) => set({ term: e.target.value })} />
          </Field>
        </div>
        <fieldset className="flex gap-2.5">
          <legend className="mb-1.5 text-sm font-medium text-muted">Color</legend>
          {COLORS.map(([color, name]) => (
            <input
              key={color}
              type="radio"
              name="color"
              aria-label={name}
              checked={form.color === color}
              onChange={() => set({ color })}
              style={{ backgroundColor: color }}
              className="size-7 cursor-pointer appearance-none rounded-full outline-offset-2 checked:outline-2 checked:outline-accent focus-visible:outline-2 focus-visible:outline-ink"
            />
          ))}
        </fieldset>
        <ErrorText>{error}</ErrorText>
        <div className="mt-2 flex justify-end gap-3">
          {course && (
            <Button kind="danger" className="mr-auto" onClick={() => remove(course.id)}>
              Delete course
            </Button>
          )}
          <Button onClick={onClose}>Cancel</Button>
          <Button kind="primary" type="submit">
            Save course
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
