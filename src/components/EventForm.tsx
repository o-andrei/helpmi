import type { FormEvent } from "react";
import { useState } from "react";
import { useStore } from "../app/store";
import { useTask } from "../app/useTask";
import { deleteEvent, type EventInput, type RecurringEvent, saveEvent } from "../db/events";
import { CourseSelect } from "./CourseSelect";
import { Button, Dialog, ErrorText, Field, fieldClass } from "./ui";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const BLANK: EventInput = { courseId: null, title: "", days: [], startTime: "", endTime: "", startDate: "", endDate: "" };

type Schedule = Omit<EventInput, "courseId" | "title">;

/** The days, times and dates of a weekly event. */
export function ScheduleFields({ value, onChange }: { value: Schedule; onChange: (patch: Partial<Schedule>) => void }) {
  const input = (label: string, type: "time" | "date", key: "startTime" | "endTime" | "startDate" | "endDate") => (
    <Field label={label}>
      <input className={fieldClass} type={type} value={value[key]} onChange={(e) => onChange({ [key]: e.target.value })} />
    </Field>
  );
  return (
    <>
      <div role="group" aria-label="Repeats on" className="flex gap-1.5">
        {DAYS.map((name, day) => (
          <button
            key={name}
            type="button"
            aria-label={name}
            aria-pressed={value.days.includes(day)}
            onClick={() => onChange({ days: value.days.includes(day) ? value.days.filter((d) => d !== day) : [...value.days, day].sort() })}
            className="size-9 rounded-full border border-line bg-canvas text-sm font-semibold text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent aria-pressed:border-accent aria-pressed:bg-accent aria-pressed:text-on-accent"
          >
            {name.slice(0, 2)}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-4">
        {input("Starts at", "time", "startTime")}
        {input("Ends at", "time", "endTime")}
        {input("First date", "date", "startDate")}
        {input("Last date", "date", "endDate")}
      </div>
    </>
  );
}

type Props = { event?: RecurringEvent; onSaved: (title: string) => void; onCancel?: () => void };

export function EventForm({ event, onSaved, onCancel }: Props) {
  const { db, changed } = useStore();
  const [form, setForm] = useState<EventInput>(event ?? BLANK);
  const { busy, error, run } = useTask();
  const set = (patch: Partial<EventInput>) => setForm({ ...form, ...patch });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      await saveEvent(db, form, event?.id);
      if (!event) setForm(BLANK);
      changed();
      onSaved(form.title.trim());
    });
  };
  const remove = (id: string) =>
    run(async () => {
      await deleteEvent(db, id);
      changed();
      onCancel?.();
    });

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <div className="flex gap-4">
        <Field label="Title">
          <input className={fieldClass} placeholder="Lecture" value={form.title} onChange={(e) => set({ title: e.target.value })} />
        </Field>
        <Field label="Course">
          <CourseSelect value={form.courseId} onChange={(courseId) => set({ courseId })} />
        </Field>
      </div>
      <ScheduleFields value={form} onChange={set} />
      <ErrorText>{error}</ErrorText>
      <div className="flex justify-end gap-3">
        {event && (
          <Button kind="danger" className="mr-auto" disabled={busy} onClick={() => remove(event.id)}>
            Delete
          </Button>
        )}
        {onCancel && <Button onClick={onCancel}>Cancel</Button>}
        <Button kind="primary" type="submit" disabled={busy}>
          {event ? "Save" : "Add weekly event"}
        </Button>
      </div>
    </form>
  );
}

export function EditEvent({ event, onClose }: { event: RecurringEvent; onClose: () => void }) {
  return (
    <Dialog title="Edit weekly event" onClose={onClose}>
      <EventForm event={event} onSaved={onClose} onCancel={onClose} />
    </Dialog>
  );
}
