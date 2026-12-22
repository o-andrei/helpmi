import { useState } from "react";
import { useQuery } from "../app/store";
import { EditAssignment } from "../components/AssignmentForm";
import { Button, Dot, PageHeader, Segmented } from "../components/ui";
import { type Assignment, listAssignments } from "../db/assignments";
import { listCourses } from "../db/courses";
import { monthWeeks, weekOf } from "../domain/calendar";
import { localDateOf, toLocalDate } from "../domain/due";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const VIEWS = [
  ["month", "Month"],
  ["week", "Week"],
] as const;

export function Calendar() {
  const today = new Date();
  const [view, setView] = useState<"month" | "week">("month");
  const [anchor, setAnchor] = useState(today);
  const [editing, setEditing] = useState<Assignment>();
  const courses = useQuery(listCourses);
  const assignments = useQuery(listAssignments);
  if (!courses || !assignments) return null;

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
                  className={`text-sm leading-[17px] font-medium ${isToday ? "grid size-6 place-items-center rounded-[7px] bg-accent font-semibold text-white" : ""}`}
                >
                  {Number(date.slice(8))}
                </span>
                <ul className="mt-1.5 flex flex-col gap-[5px]">
                  {assignments
                    .filter((a) => a.dueAt && localDateOf(a.dueAt) === date)
                    .map((a) => (
                      <li key={a.id}>
                        <button
                          type="button"
                          title={a.title}
                          onClick={() => setEditing(a)}
                          className="flex w-full items-center gap-1.5 rounded-md bg-canvas px-1.5 py-1 text-left text-[13px] leading-4 font-medium focus-visible:outline-2 focus-visible:outline-accent"
                        >
                          <Dot color={colorOf(a.courseId)} size={6} />
                          <span className={`truncate ${a.status === "done" ? "text-muted line-through" : ""}`}>{a.title}</span>
                        </button>
                      </li>
                    ))}
                </ul>
              </div>
            );
          })}
        </div>
      </div>
      {editing && <EditAssignment assignment={editing} onClose={() => setEditing(undefined)} />}
    </>
  );
}
