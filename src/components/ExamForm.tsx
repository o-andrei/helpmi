import { type FormEvent, useState } from "react";
import { useStore } from "../app/store";
import { useTask } from "../app/useTask";
import { deleteExam, type Exam, saveExam } from "../db/exams";
import { CourseSelect } from "./CourseSelect";
import { Button, Dialog, ErrorText, Field, fieldClass } from "./ui";

type Props = { exam?: Exam; onSaved: (id: string) => void; onClose: () => void; onDeleted?: () => void };

export function ExamForm({ exam, onSaved, onClose, onDeleted }: Props) {
  const { db, changed } = useStore();
  const { busy, error, run } = useTask();
  const [form, setForm] = useState({ name: exam?.name ?? "", courseId: exam?.courseId ?? null, examDate: exam?.examDate ?? null });
  const set = (patch: Partial<typeof form>) => setForm({ ...form, ...patch });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const id = await saveExam(db, form, exam?.id);
      changed();
      onSaved(id);
    });
  };
  const remove = (id: string) =>
    run(async () => {
      await deleteExam(db, id);
      onDeleted?.();
      changed();
    });

  return (
    <Dialog title={exam ? "Edit study set" : "New study set"} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Field label="Name">
          <input className={fieldClass} placeholder="Midterm, or a chapter" value={form.name} onChange={(e) => set({ name: e.target.value })} />
        </Field>
        <div className="flex gap-4">
          <Field label="Course">
            <CourseSelect value={form.courseId} onChange={(courseId) => set({ courseId })} />
          </Field>
          <Field label="Exam date (optional)">
            <input className={fieldClass} type="date" value={form.examDate ?? ""} onChange={(e) => set({ examDate: e.target.value || null })} />
          </Field>
        </div>
        <ErrorText>{error}</ErrorText>
        <div className="mt-2 flex justify-end gap-3">
          {exam && (
            <Button kind="danger" className="mr-auto" disabled={busy} onClick={() => remove(exam.id)}>
              Delete study set
            </Button>
          )}
          <Button onClick={onClose}>Cancel</Button>
          <Button kind="primary" type="submit" disabled={busy}>
            {exam ? "Save" : "Create"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
