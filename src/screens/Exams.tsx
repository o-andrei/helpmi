import { useState } from "react";
import type { Go } from "../app/routes";
import { useQuery } from "../app/store";
import { ExamForm } from "../components/ExamForm";
import { Button, Dot, Empty, PageHeader, Section } from "../components/ui";
import { listCourses } from "../db/courses";
import { listExams } from "../db/exams";

const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? "" : "s"}`;

export function Exams({ go }: { go: Go }) {
  const [adding, setAdding] = useState(false);
  const exams = useQuery(listExams);
  const courses = useQuery(listCourses);
  if (!exams || !courses) return null;

  return (
    <>
      <PageHeader title="Exam prep" subtitle="Turn your lecture material and practice exams into study sets">
        <Button kind="primary" onClick={() => setAdding(true)}>
          New exam prep
        </Button>
      </PageHeader>
      <Section title="Study sets" aside={exams.length > 0 && plural(exams.length, "set")}>
        {exams.length === 0 && <Empty>Create an exam, add your notes and practice exams, and Helpmi builds flashcards, notes and questions from them.</Empty>}
        <div className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-4">
          {exams.map((exam) => {
            const course = courses.find((c) => c.id === exam.courseId);
            const isReady = exam.flashcards !== null;
            const date = exam.examDate && new Date(`${exam.examDate}T12:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });
            return (
              <button
                key={exam.id}
                type="button"
                onClick={() => go({ screen: "exam", examId: exam.id })}
                className="rounded-[14px] border border-line bg-surface p-[18px] text-left hover:border-accent focus-visible:outline-2 focus-visible:outline-accent"
              >
                <span className="flex items-center gap-2 text-[13px] font-medium text-muted">
                  <Dot color={course?.color} />
                  {[course?.code || course?.name || "No course", date].filter(Boolean).join(" · ")}
                </span>
                <span className="mt-3 block truncate text-[17px] leading-[22px] font-semibold">{exam.name}</span>
                <span className="mt-1 block text-[13px] text-muted">
                  {plural(exam.sources, "source")} · {isReady ? plural(exam.flashcards ?? 0, "flashcard") : "No study tools yet"}
                </span>
                <span className="mt-3.5 flex items-center justify-between border-t border-line pt-3.5 text-[13px]">
                  <span className={`rounded-md px-2 py-1 font-medium ${isReady ? "bg-accent-soft text-accent" : "bg-canvas text-muted"}`}>{isReady ? "Ready to study" : "Draft"}</span>
                  <span className="text-sm font-semibold text-accent">{isReady ? "Open set" : "Continue"} ›</span>
                </span>
              </button>
            );
          })}
        </div>
      </Section>
      {adding && <ExamForm onSaved={(examId) => go({ screen: "exam", examId })} onClose={() => setAdding(false)} />}
    </>
  );
}
