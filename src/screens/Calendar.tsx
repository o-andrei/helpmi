import { useState } from "react";
import type { Go } from "../app/routes";
import { useQuery } from "../app/store";
import { EditAssignment } from "../components/AssignmentForm";
import { EditEvent } from "../components/EventForm";
import { Button, Dot, PageHeader, Segmented } from "../components/ui";
import { type Assignment, listAssignments } from "../db/assignments";
import { listCourses } from "../db/courses";
import { listEvents, type RecurringEvent } from "../db/events";
import { listExams } from "../db/exams";
import { monthWeeks, weekOf } from "../domain/calendar";
import { formatTime, localDateOf, toLocalDate } from "../domain/due";
import { occurrencesOn } from "../domain/recurrence";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const VIEWS = [
  ["month", "Month"],
  ["week", "Week"],
] as const;

type EntryProps = { title: string; time?: string; showTime?: boolean; color?: string; done?: boolean; exam?: boolean; onClick: () => void };

function Entry({ title, time, showTime, color, done, exam, onClick }: EntryProps) {
  return (
    <li>
      <button
        type="button"
        title={time ? `${time} ${title}` : title}
        onClick={onClick}
        className={`flex w-full items-center gap-1.5 rounded-md px-1.5 py-1 text-left text-[13px] leading-4 font-medium focus-visible:outline-2 focus-visible:outline-accent ${exam ? "bg-accent-soft text-accent" : "bg-canvas"}`}
      >
        <Dot color={color} size={6} />
        {showTime && <span className="shrink-0 text-muted">{time}</span>}
        <span className={`truncate ${done ? "text-muted line-through" : ""}`}>{title}</span>
      </button>
    </li>
  );
}

export function Calendar({ go }: { go: Go }) {
  const today = new Date();
  const [view, setView] = useState<"month" | "week">("month");
  const [anchor, setAnchor] = useState(today);
  const [editing, setEditing] = useState<Assignment>();
  const [editingEvent, setEditingEvent] = useState<{ event: RecurringEvent; date: string }>();
  const courses = useQuery(listCourses);
  const assignments = useQuery(listAssignments);
  const events = useQuery(listEvents);
  const exams = useQuery(listExams);
  if (!courses || !assignments || !events || !exams) return null;

  const colorOf = (courseId: string | null) => courses.find((c) => c.id === courseId)?.color;
  const weeks = view === "month" ? monthWeeks(anchor.getFullYear(), anchor.getMonth()) : [weekOf(anchor)];
  const step = (by: number) =>
    setAnchor(
      view === "month"
        ? new Date(anchor.getFullYear(), anchor.getMonth() + by, 1)
        : new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() + by * 7),
    );

  return (
    <>
      <PageHeader title={anchor.toLocaleDateString("en-US", { month: "long", year: "numeric" })}>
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
      </PageHeader>
      <div className="overflow-hidden rounded-[14px] border border-line bg-line">
        <div className="grid grid-cols-7 bg-canvas py-2.5 text-center text-[13px] leading-4 font-medium text-muted">
          {WEEKDAYS.map((day) => (
            <span key={day}>{day}</span>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-px pt-px">
          {weeks.flat().map((date, i) => {
            const height = view === "month" ? "min-h-[117px]" : "min-h-[480px]";
            if (!date) return <div key={`blank-${i}`} className={`bg-canvas ${height}`} />;
            const isToday = date === toLocalDate(today);
            const label = new Date(`${date}T12:00`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
            return (
              <div key={date} role="group" aria-label={label} className={`min-w-0 p-2.5 ${height} ${isToday ? "bg-today" : "bg-surface"}`}>
                <span
                  className={`text-sm leading-[17px] font-medium ${isToday ? "grid size-6 place-items-center rounded-[7px] bg-accent font-semibold text-on-accent" : ""}`}
                >
                  {Number(date.slice(8))}
                </span>
                <ul className="mt-1.5 flex flex-col gap-[5px]">
                  {exams
                    .filter((e) => e.examDate === date)
                    .map((e) => (
                      <Entry key={e.id} exam title={e.name} color={colorOf(e.courseId)} onClick={() => go({ screen: "exam", examId: e.id })} />
                    ))}
                  {occurrencesOn(events, date).map((e) => (
                    <Entry key={e.id} title={e.title} time={formatTime(e.startTime)} showTime={view === "week"} color={colorOf(e.courseId)} onClick={() => setEditingEvent({ event: e, date })} />
                  ))}
                  {assignments
                    .filter((a) => a.dueAt && localDateOf(a.dueAt) === date)
                    .map((a) => (
                      <Entry key={a.id} title={a.title} done={a.status === "done"} color={colorOf(a.courseId)} onClick={() => setEditing(a)} />
                    ))}
                </ul>
              </div>
            );
          })}
        </div>
      </div>
      {editingEvent && <EditEvent {...editingEvent} onClose={() => setEditingEvent(undefined)} />}
      {editing && <EditAssignment assignment={editing} onClose={() => setEditing(undefined)} />}
    </>
  );
}
