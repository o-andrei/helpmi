import { type FormEvent, useState } from "react";
import { useQuery, useStore } from "../app/store";
import { useTask } from "../app/useTask";
import { listCourses } from "../db/courses";
import { deleteSession, listSessions, logSession } from "../db/sessions";
import { toLocalDate } from "../domain/due";
import { CourseSelect } from "./CourseSelect";
import { Button, Card, ErrorText, fieldClass, Section } from "./ui";

const formatMinutes = (minutes: number) => (minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`);

export function StudyLog() {
  const { db, changed } = useStore();
  const { busy, error, run } = useTask();
  const [form, setForm] = useState({ learned: "", practiced: "", minutes: "", courseId: null as string | null });
  const set = (patch: Partial<typeof form>) => setForm({ ...form, ...patch });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      await logSession(db, { ...form, minutes: Number(form.minutes), date: toLocalDate(new Date()) });
      set({ learned: "", practiced: "", minutes: "" });
      changed();
    });
  };

  return (
    <Section title="Today’s study log">
      <Card className="p-[18px]">
        <form onSubmit={submit} className="flex flex-col gap-3">
          <textarea aria-label="What did you learn today?" placeholder="What did you learn today?" rows={2} className={fieldClass} value={form.learned} onChange={(e) => set({ learned: e.target.value })} />
          <textarea aria-label="What did you practice?" placeholder="What did you practice?" rows={2} className={fieldClass} value={form.practiced} onChange={(e) => set({ practiced: e.target.value })} />
          <CourseSelect label="Studied course" value={form.courseId} onChange={(courseId) => set({ courseId })} />
          <div className="flex justify-between gap-3">
            <input aria-label="Minutes" placeholder="Minutes" type="number" min="0" className={`${fieldClass} max-w-28`} value={form.minutes} onChange={(e) => set({ minutes: e.target.value })} />
            <Button kind="primary" type="submit" disabled={busy}>
              Log it
            </Button>
          </div>
          <ErrorText>{error}</ErrorText>
        </form>
      </Card>
    </Section>
  );
}

/** Everything logged in the last seven days, today included. */
export function StudyWeek() {
  const { db, changed } = useStore();
  const courses = useQuery(listCourses) ?? [];
  const now = new Date();
  const from = toLocalDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6));
  const sessions = (useQuery(listSessions) ?? []).filter((s) => s.date >= from);
  if (!sessions.length) return null;

  return (
    <Section title="Last 7 days" aside={formatMinutes(sessions.reduce((sum, s) => sum + s.minutes, 0))}>
      <Card>
        <ul className="divide-y divide-line">
          {sessions.map((session) => {
            const course = courses.find((c) => c.id === session.courseId);
            const day = new Date(`${session.date}T12:00`).toLocaleDateString("en-US", { weekday: "short" });
            const text = [session.learned, session.practiced].filter(Boolean).join(" · ");
            return (
              <li key={session.id} className="flex items-start gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-[15px] leading-[22px] break-words">{text}</p>
                  <p className="text-[13px] text-muted">{[day, course && (course.code || course.name), session.minutes > 0 && formatMinutes(session.minutes)].filter(Boolean).join(" · ")}</p>
                </div>
                <button
                  type="button"
                  aria-label={`Delete log: ${text}`}
                  onClick={async () => {
                    await deleteSession(db, session.id);
                    changed();
                  }}
                  className="rounded px-1.5 text-lg leading-6 text-muted hover:text-danger focus-visible:outline-2 focus-visible:outline-accent"
                >
                  ×
                </button>
              </li>
            );
          })}
        </ul>
      </Card>
    </Section>
  );
}
