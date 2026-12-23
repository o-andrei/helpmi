import { useState } from "react";
import type { Go } from "../app/routes";
import { useQuery } from "../app/store";
import { AssignmentForm, EditAssignment } from "../components/AssignmentForm";
import { CalendarButton, type CalendarItem } from "../components/CalendarItem";
import { CalendarSelection } from "../components/CalendarSelection";
import { EditEvent, EventForm } from "../components/EventForm";
import { Button, Dialog, Dot, PageHeader, Segmented } from "../components/ui";
import { WeekGrid } from "../components/WeekGrid";
import { listAssignments } from "../db/assignments";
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
  const today = new Date();
  const [view, setView] = useState<"month" | "week">("month");
  const [anchor, setAnchor] = useState(today);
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
      ...exams.filter((e) => e.examDate === date).map((e) => ({ ...about(e), kind: "exam" as const, key: `exam ${e.id}`, title: e.name, source: e })),
      ...occurrencesOn(events, date).map((e) => ({ ...about(e), kind: "event" as const, key: `event ${e.id} ${date}`, title: e.title, source: e })),
      ...assignments
        .filter((a) => a.dueAt && localDateOf(a.dueAt) === date)
        .map((a) => {
          const { time } = splitDueAt(a.dueAt);
          return { ...about(a), kind: "assignment" as const, key: `assignment ${a.id}`, title: a.title, source: a, time: time && `Due ${formatTime(time)}` };
        }),
    ];
    return all.filter((item) => !hidden.includes(item.source.courseId ?? ""));
  };

  const weeks = view === "month" ? monthWeeks(anchor.getFullYear(), anchor.getMonth()) : [weekOf(anchor)];
  const step = (by: number) =>
    setAnchor(
      view === "month"
        ? new Date(anchor.getFullYear(), anchor.getMonth() + by, 1)
        : new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() + by * 7),
    );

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
  const add = (slot: Slot) => !selection && setAdding(slot);
  const toggleCourse = (id: string) => {
    setHidden(hidden.includes(id) ? hidden.filter((h) => h !== id) : [...hidden, id]);
    // Nothing that is out of sight should stay chosen.
    if (selection) setSelection(new Map());
  };

  const dayHeader = (date: string) => {
    const isToday = date === toLocalDate(today);
    const number = `grid size-6 place-items-center rounded-[7px] text-sm leading-[17px] font-medium ${isToday ? "bg-accent font-semibold text-on-accent" : ""}`;
    return (
      <div className="flex items-center gap-1.5">
        {selection ? (
          <button
            type="button"
            aria-label={`Select ${labelOf(date)}`}
            onClick={() => toggle(itemsOn(date))}
            className={`${number} ring-1 ring-line-strong hover:ring-accent focus-visible:outline-2 focus-visible:outline-accent`}
          >
            {Number(date.slice(8))}
          </button>
        ) : (
          <span className={number}>{Number(date.slice(8))}</span>
        )}
        {view === "week" && <span className={`text-[13px] font-medium ${isToday ? "text-accent" : "text-muted"}`}>{WEEKDAYS[noon(date).getDay()]}</span>}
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
      <PageHeader title={view === "week" ? weekTitle(weekOf(anchor)) : anchor.toLocaleDateString("en-US", { month: "long", year: "numeric" })}>
        <Button aria-label={`Previous ${view}`} onClick={() => step(-1)}>
          ‹
        </Button>
        <Button aria-label={`Current ${view}`} onClick={() => setAnchor(today)}>
          Today
        </Button>
        <Button aria-label={`Next ${view}`} onClick={() => step(1)}>
          ›
        </Button>
        <Segmented label="Calendar view" options={VIEWS} value={view} onChange={setView} />
        {!selection && <Button onClick={() => setSelection(new Map())}>Select</Button>}
      </PageHeader>
      {courses.length > 0 && (
        <div role="group" aria-label="Courses to show" className="mb-3 flex flex-wrap gap-2">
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
      )}
      {selection && (
        <div className="sticky top-0 z-10 mb-3">
          <CalendarSelection items={[...selection.values()]} onDone={() => setSelection(undefined)} />
        </div>
      )}
      {view === "week" ? (
        <WeekGrid
          dates={weekOf(anchor)}
          itemsOn={itemsOn}
          labelOf={labelOf}
          dayHeader={dayHeader}
          isSelected={(item) => selection?.has(item.key)}
          onItem={clickItem}
          onSlot={(date, slot) => add({ date, ...slot })}
        />
      ) : (
        <div className="overflow-hidden rounded-[14px] border border-line bg-line">
          <div className="grid grid-cols-7 bg-canvas py-2.5 text-center text-[13px] leading-4 font-medium text-muted">
            {WEEKDAYS.map((day) => (
              <span key={day}>{day}</span>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-px pt-px">
            {weeks.flat().map((date, i) => {
              if (!date) return <div key={`blank-${i}`} className="min-h-[117px] bg-canvas" />;
              return (
                <div
                  key={date}
                  role="group"
                  aria-label={labelOf(date)}
                  onClick={(e) => e.target === e.currentTarget && add({ date })}
                  className={`group/day min-h-[117px] min-w-0 p-2 ${date === toLocalDate(today) ? "bg-today" : "bg-surface"}`}
                >
                  {dayHeader(date)}
                  <ul className="mt-1.5 flex flex-col gap-1">
                    {itemsOn(date).map((item) => (
                      <li key={item.key}>
                        <CalendarButton item={item} selected={selection?.has(item.key)} onClick={() => clickItem(item)} />
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        </div>
      )}
      {adding && <AddOnDay slot={adding} onClose={() => setAdding(undefined)} />}
      {opened?.kind === "event" && <EditEvent event={opened.source} date={opened.date} onClose={() => setOpened(undefined)} />}
      {opened?.kind === "assignment" && <EditAssignment assignment={opened.source} onClose={() => setOpened(undefined)} />}
    </>
  );
}
