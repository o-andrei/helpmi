import { Fragment, type ReactNode, useState } from "react";
import type { Go } from "../app/routes";
import { useQuery, useStore } from "../app/store";
import { useNow } from "../app/useNow";
import { AssignmentForm, EditAssignment } from "../components/AssignmentForm";
import { CalendarEntry, type CalendarItem, CalendarKey } from "../components/CalendarItem";
import { CalendarSelection } from "../components/CalendarSelection";
import { EditEvent, EventForm } from "../components/EventForm";
import { Button, Dialog, Dot, PageHeader, Segmented } from "../components/ui";
import { TimeGrid } from "../components/TimeGrid";
import { listAssignments, setStatus } from "../db/assignments";
import { listCourses } from "../db/courses";
import { listEvents } from "../db/events";
import { listExams } from "../db/exams";
import { monthWeeks, weekOf } from "../domain/calendar";
import { formatTime, localDateOf, splitDueAt, toLocalDate } from "../domain/due";
import { occurrencesOn } from "../domain/recurrence";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const VIEWS = [
  ["month", "Month"],
  ["week", "Week"],
  ["day", "Day"],
] as const;
const KINDS = [
  ["assignment", "Assignment"],
  ["event", "Event"],
] as const;

type Slot = { date: string; startTime?: string; endTime?: string };

const noon = (date: string) => new Date(`${date}T12:00`);
const labelOf = (date: string) => noon(date).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
const monthOf = (date: string) => noon(date).toLocaleDateString("en-US", { month: "long" });

function weekTitle(dates: string[]): string {
  const [first, last] = [dates[0], dates[6]];
  const end = monthOf(first) === monthOf(last) ? "" : `${monthOf(last)} `;
  return `${monthOf(first)} ${Number(first.slice(8))} – ${end}${Number(last.slice(8))}, ${last.slice(0, 4)}`;
}

/** A day's items. Today also has a line between what has started and what is still to come. */
function MonthDay({ items, now, entry }: { items: CalendarItem[]; now?: Date; entry: (item: CalendarItem) => ReactNode }) {
  const time = now && splitDueAt(now.toISOString()).time;
  const next = items.findIndex((item) => item.kind === "event" && !!time && item.source.startTime > time);
  const line = time && (
    <li key="now" className="flex items-center gap-1 text-[10px] leading-3 font-semibold text-danger">
      {formatTime(time)}
      <span aria-hidden="true" className="h-px flex-1 bg-danger" />
    </li>
  );
  return (
    <ul className="mt-1 flex flex-col gap-1">
      {items.map((item, i) => (
        <Fragment key={item.key}>
          {i === next && line}
          <li>{entry(item)}</li>
        </Fragment>
      ))}
      {next < 0 && line}
    </ul>
  );
}

function AddOnDay({ slot, onClose }: { slot: Slot; onClose: () => void }) {
  const { date, startTime = "", endTime = "" } = slot;
  // A clicked time means an event. A clicked day is more often a due date.
  const [kind, setKind] = useState<"assignment" | "event">(startTime ? "event" : "assignment");
  return (
    <Dialog title={`Add on ${labelOf(date)}`} onClose={onClose}>
      <div className="mb-4">
        <Segmented label="Kind" options={KINDS} value={kind} onChange={setKind} />
      </div>
      {kind === "assignment" ? (
        <AssignmentForm date={date} onSaved={onClose} onCancel={onClose} />
      ) : (
        <EventForm initial={{ startDate: date, startTime, endTime }} onSaved={onClose} onCancel={onClose} />
      )}
    </Dialog>
  );
}

export function Calendar({ go }: { go: Go }) {
  const { db, changed } = useStore();
  const now = useNow();
  const today = toLocalDate(now);
  const [view, setView] = useState<"month" | "week" | "day">("month");
  const [anchor, setAnchor] = useState(now);
  const [opened, setOpened] = useState<CalendarItem>();
  const [adding, setAdding] = useState<Slot>();
  const [hidden, setHidden] = useState<string[]>([]);
  /** Chosen items by key, or undefined when not selecting. */
  const [selection, setSelection] = useState<Map<string, CalendarItem>>();
  const courses = useQuery(listCourses);
  const assignments = useQuery(listAssignments);
  const events = useQuery(listEvents);
  const exams = useQuery(listExams);
  if (!courses || !assignments || !events || !exams) return null;

  const itemsOn = (date: string): CalendarItem[] => {
    const about = (source: { id: string; courseId: string | null }) => {
      const course = courses.find((c) => c.id === source.courseId);
      return { date, color: course?.color, code: course?.code || course?.name || "" };
    };
    const all: CalendarItem[] = [
      ...exams.filter((e) => e.examDate === date).map((e) => ({ ...about(e), kind: "exam" as const, key: `exam ${e.id}`, title: e.name, notes: "", source: e })),
      ...assignments
        .filter((a) => a.dueAt && localDateOf(a.dueAt) === date)
        .map((a) => {
          const { time } = splitDueAt(a.dueAt);
          return { ...about(a), kind: "assignment" as const, key: `assignment ${a.id}`, title: a.title, notes: a.description, source: a, time: time && `Due ${formatTime(time)}` };
        }),
      ...occurrencesOn(events, date).map((e) => ({ ...about(e), kind: "event" as const, key: `event ${e.id} ${date}`, title: e.title, notes: e.notes, source: e })),
    ];
    return all.filter((item) => !hidden.includes(item.source.courseId ?? ""));
  };

  const step = (by: number) => {
    const [year, month, date] = [anchor.getFullYear(), anchor.getMonth(), anchor.getDate()];
    setAnchor(view === "month" ? new Date(year, month + by, 1) : new Date(year, month, date + by * (view === "week" ? 7 : 1)));
  };
  const title = {
    month: anchor.toLocaleDateString("en-US", { month: "long", year: "numeric" }),
    week: weekTitle(weekOf(anchor)),
    day: labelOf(toLocalDate(anchor)),
  }[view];

  /** Adds the items, or removes them if all of them were already chosen. */
  const toggle = (items: CalendarItem[]) => {
    const next = new Map(selection);
    const remove = items.every((item) => next.has(item.key));
    for (const item of items) {
      if (remove) next.delete(item.key);
      else next.set(item.key, item);
    }
    setSelection(next);
  };
  const clickItem = (item: CalendarItem) => {
    if (selection) toggle([item]);
    else if (item.kind === "exam") go({ screen: "exam", examId: item.source.id });
    else setOpened(item);
  };
  const entry = (item: CalendarItem) => (
    <CalendarEntry
      item={item}
      detailed={view === "day"}
      selected={selection?.has(item.key)}
      onClick={() => clickItem(item)}
      onTick={async (assignment, done) => {
        await setStatus(db, assignment.source.id, done ? "done" : "todo");
        changed();
      }}
    />
  );
  const add = (slot: Slot) => !selection && setAdding(slot);
  const toggleCourse = (id: string) => {
    setHidden(hidden.includes(id) ? hidden.filter((h) => h !== id) : [...hidden, id]);
    // Nothing that is out of sight should stay chosen.
    if (selection) setSelection(new Map());
  };

  const dayHeader = (date: string) => {
    const isToday = date === today;
    const number = `grid size-6 place-items-center rounded-[7px] text-[13px] leading-4 font-medium focus-visible:outline-2 focus-visible:outline-accent ${isToday ? "bg-accent font-semibold text-on-accent" : "hover:bg-accent-soft"}`;
    return (
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          aria-label={`${selection ? "Select" : "Show"} ${labelOf(date)}`}
          onClick={() => {
            if (selection) return toggle(itemsOn(date));
            setAnchor(noon(date));
            setView("day");
          }}
          className={`${number} ${selection ? "ring-1 ring-line-strong hover:ring-accent" : ""}`}
        >
          {Number(date.slice(8))}
        </button>
        {view !== "month" && <span className={`text-[13px] font-medium ${isToday ? "text-accent" : "text-muted"}`}>{WEEKDAYS[noon(date).getDay()]}</span>}
        {!selection && (
          <button
            type="button"
            aria-label={`Add on ${labelOf(date)}`}
            title="Add"
            onClick={() => add({ date })}
            className="ml-auto grid size-6 place-items-center rounded-md text-base leading-none text-muted opacity-0 group-hover/day:opacity-100 hover:bg-accent-soft hover:text-accent focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-accent"
          >
            +
          </button>
        )}
      </div>
    );
  };

  return (
    <>
      <PageHeader title={title}>
        <Button aria-label={`Previous ${view}`} onClick={() => step(-1)}>
          ‹
        </Button>
        <Button aria-label={`Current ${view}`} onClick={() => setAnchor(now)}>
          Today
        </Button>
        <Button aria-label={`Next ${view}`} onClick={() => step(1)}>
          ›
        </Button>
        <Segmented label="Calendar view" options={VIEWS} value={view} onChange={setView} />
        {!selection && <Button onClick={() => setSelection(new Map())}>Select</Button>}
      </PageHeader>
      <div className="mb-3 flex items-center gap-4">
        <div role="group" aria-label="Courses to show" className="flex flex-wrap gap-2">
          {courses.map((course) => (
            <button
              key={course.id}
              type="button"
              aria-pressed={!hidden.includes(course.id)}
              title="Show or hide this course"
              onClick={() => toggleCourse(course.id)}
              className="flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-[13px] leading-4 font-medium text-muted line-through opacity-60 hover:border-accent focus-visible:outline-2 focus-visible:outline-accent aria-pressed:bg-surface aria-pressed:text-ink aria-pressed:no-underline aria-pressed:opacity-100"
            >
              <Dot color={course.color} />
              {course.code || course.name}
            </button>
          ))}
        </div>
        <CalendarKey />
      </div>
      {selection && (
        <div className="sticky top-0 z-10 mb-3">
          <CalendarSelection items={[...selection.values()]} onDone={() => setSelection(undefined)} />
        </div>
      )}
      {view === "month" ? (
        <div className="overflow-hidden rounded-[14px] border border-line bg-line">
          <div className="grid grid-cols-7 bg-canvas py-1.5 text-center text-xs font-medium text-muted">
            {WEEKDAYS.map((day) => (
              <span key={day}>{day}</span>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-px pt-px">
            {monthWeeks(anchor.getFullYear(), anchor.getMonth())
              .flat()
              .map((date, i) =>
                date ? (
                  <div
                    key={date}
                    role="group"
                    aria-label={labelOf(date)}
                    onClick={(e) => e.target === e.currentTarget && add({ date })}
                    className={`group/day min-h-[88px] min-w-0 p-1.5 ${date === today ? "bg-today" : "bg-surface"}`}
                  >
                    {dayHeader(date)}
                    <MonthDay items={itemsOn(date)} now={date === today ? now : undefined} entry={entry} />
                  </div>
                ) : (
                  <div key={`blank-${i}`} className="min-h-[88px] bg-canvas" />
                ),
              )}
          </div>
        </div>
      ) : (
        <TimeGrid
          dates={view === "week" ? weekOf(anchor) : [toLocalDate(anchor)]}
          now={now}
          itemsOn={itemsOn}
          labelOf={labelOf}
          dayHeader={dayHeader}
          dueItem={entry}
          isSelected={(item) => selection?.has(item.key)}
          onItem={clickItem}
          onSlot={(date, slot) => add({ date, ...slot })}
        />
      )}
      {adding && <AddOnDay slot={adding} onClose={() => setAdding(undefined)} />}
      {opened?.kind === "event" && <EditEvent event={opened.source} date={opened.date} onClose={() => setOpened(undefined)} />}
      {opened?.kind === "assignment" && <EditAssignment assignment={opened.source} onClose={() => setOpened(undefined)} />}
    </>
  );
}
