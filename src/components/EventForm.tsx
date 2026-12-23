import type { FormEvent } from "react";
import { useState } from "react";
import { useStore } from "../app/store";
import { useTask } from "../app/useTask";
import { deleteEvent, type EventInput, type RecurringEvent, saveEvent, setSkippedDates } from "../db/events";
import { CourseSelect } from "./CourseSelect";
import { TimeField } from "./TimeField";
import { Button, Checkbox, Dialog, ErrorText, Field, fieldClass } from "./ui";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const BLANK: EventInput = { courseId: null, title: "", days: [], startTime: "", endTime: "", startDate: "", endDate: "" };

type Schedule = Omit<EventInput, "courseId" | "title" | "notes">;

type FieldsProps = { value: Schedule; onChange: (patch: Partial<Schedule>) => void };

function TimeFields({ value, onChange }: FieldsProps) {
  return (
    <>
      <Field label="Starts at">
        <TimeField label="Starts at" value={value.startTime} onChange={(startTime) => onChange({ startTime })} />
      </Field>
      <Field label="Ends at">
        <TimeField label="Ends at" value={value.endTime} after={value.startTime} onChange={(endTime) => onChange({ endTime })} />
      </Field>
    </>
  );
}

export function AllDay({ value, onChange }: FieldsProps) {
  return (
    <label className="flex cursor-pointer items-center gap-2.5 text-[15px]">
      <Checkbox label="All day" checked={!!value.isAllDay} onChange={(isAllDay) => onChange({ isAllDay })} />
      All day
    </label>
  );
}

/** The days, times and dates of a weekly event. */
export function ScheduleFields({ value, onChange }: FieldsProps) {
  const input = (label: string, key: "startDate" | "endDate") => (
    <Field label={label}>
      <input className={fieldClass} type="date" value={value[key]} onChange={(e) => onChange({ [key]: e.target.value })} />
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
        {!value.isAllDay && <TimeFields value={value} onChange={onChange} />}
        {input("First date", "startDate")}
        {input("Last date", "endDate")}
      </div>
    </>
  );
}

type Props = {
  event?: RecurringEvent;
  /** The day that was opened, for changing only that day. */
  date?: string;
  /** Starts a new event with these, as a single day. */
  initial?: Partial<EventInput>;
  onSaved: (title: string) => void;
  onCancel?: () => void;
};

const shortDate = (date: string) => new Date(`${date}T12:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });

export function EventForm({ event, date, initial, onSaved, onCancel }: Props) {
  const { db, changed } = useStore();
  const isSeries = !!event && event.startDate !== event.endDate;
  const [form, setForm] = useState<EventInput>(event ?? { ...BLANK, ...initial });
  const [once, setOnce] = useState(!!initial || (!!event && !isSeries));
  const [onceDate, setOnceDate] = useState(date ?? form.startDate);
  const { busy, error, run } = useTask();
  const set = (patch: Partial<EventInput>) => setForm({ ...form, ...patch });
  // Changing one day of a series takes that day out of it and gives it an event of its own.
  const splitFrom = isSeries && once && date ? { ...event, date } : undefined;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      if (once && !onceDate) throw new Error("Choose a date");
      const input = once ? { ...form, days: [new Date(`${onceDate}T12:00`).getDay()], startDate: onceDate, endDate: onceDate } : form;
      await saveEvent(db, input, splitFrom ? undefined : event?.id);
      if (splitFrom) await setSkippedDates(db, splitFrom.id, [...splitFrom.skippedDates, splitFrom.date]);
      if (!event) setForm(BLANK);
      changed();
      onSaved(form.title.trim());
    });
  };
  const remove = (id: string) =>
    run(async () => {
      if (splitFrom) await setSkippedDates(db, id, [...splitFrom.skippedDates, splitFrom.date]);
      else await deleteEvent(db, id);
      changed();
      onCancel?.();
    });
  const restore = (id: string, dates: string[]) =>
    run(async () => {
      await setSkippedDates(db, id, dates);
      changed();
      onCancel?.();
    });

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      {isSeries && date && <p className="-mt-2 text-sm text-muted">{shortDate(date)}</p>}
      <div className="flex gap-4">
        <Field label="Title">
          <input className={fieldClass} placeholder="Lecture" value={form.title} onChange={(e) => set({ title: e.target.value })} />
        </Field>
        <Field label="Course">
          <CourseSelect value={form.courseId} onChange={(courseId) => set({ courseId })} />
        </Field>
      </div>
      <div className="flex gap-6">
        {(!isSeries || date) && (
          <label className="flex cursor-pointer items-center gap-2.5 text-[15px]">
            <Checkbox label={isSeries ? "Only this day" : "One day only"} checked={once} onChange={setOnce} />
            {isSeries ? "Only this day" : "One day only"}
          </label>
        )}
        <AllDay value={form} onChange={set} />
      </div>
      {once ? (
        <div className="grid grid-cols-3 gap-4">
          <Field label="Date">
            <input className={fieldClass} type="date" value={onceDate} onChange={(e) => setOnceDate(e.target.value)} />
          </Field>
          {!form.isAllDay && <TimeFields value={form} onChange={set} />}
        </div>
      ) : (
        <ScheduleFields value={form} onChange={set} />
      )}
      <Field label="Notes">
        <textarea className={fieldClass} rows={2} placeholder="Room, what to bring…" value={form.notes ?? ""} onChange={(e) => set({ notes: e.target.value })} />
      </Field>
      {event && !once && event.skippedDates.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
          Skipped:
          {event.skippedDates.map((skipped) => (
            <button
              key={skipped}
              type="button"
              aria-label={`Restore ${shortDate(skipped)}`}
              title="Click to bring this day back"
              disabled={busy}
              onClick={() => restore(event.id, event.skippedDates.filter((d) => d !== skipped))}
              className="rounded-md border border-line px-2 py-1 text-[13px] leading-4 font-medium text-accent hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-accent"
            >
              {shortDate(skipped)} ↺
            </button>
          ))}
        </div>
      )}
      <ErrorText>{error}</ErrorText>
      <div className="flex justify-end gap-3">
        {event && (
          <Button kind="danger" className="mr-auto" disabled={busy} onClick={() => remove(event.id)}>
            {splitFrom ? "Delete this day" : isSeries ? "Delete every day" : "Delete"}
          </Button>
        )}
        {onCancel && <Button onClick={onCancel}>Cancel</Button>}
        <Button kind="primary" type="submit" disabled={busy}>
          {splitFrom ? "Save this day" : event ? "Save" : "Add event"}
        </Button>
      </div>
    </form>
  );
}

export function EditEvent({ event, date, onClose }: { event: RecurringEvent; date: string; onClose: () => void }) {
  return (
    <Dialog title="Edit event" onClose={onClose}>
      <EventForm event={event} date={date} onSaved={onClose} onCancel={onClose} />
    </Dialog>
  );
}
