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
      <PageHeader title="Study" subtitle="Practice questions and interactive lessons for an exam, a chapter or a whole course">
        <Button kind="primary" onClick={() => setAdding(true)}>
          New study set
        </Button>
      </PageHeader>
      <Section title="Study sets" aside={exams.length > 0 && plural(exams.length, "set")}>
        {exams.length === 0 && <Empty>Create a study set, then fill it with practice questions and interactive lessons.</Empty>}
        <div className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-4">
          {exams.map((exam) => {
            const course = courses.find((c) => c.id === exam.courseId);
            const contents = [
              exam.questions && plural(exam.questions, "question"),
              exam.lessons && plural(exam.lessons, "lesson"),
              exam.flashcards && plural(exam.flashcards, "card"),
            ].filter(Boolean);
            const isReady = contents.length > 0;
            const date = exam.examDate && new Date(`${exam.examDate}T12:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });
            return (
              <button
                key={exam.id}
                type="button"
                onClick={() => go({ screen: "exam", examId: exam.id })}
                className="rounded-lg border border-line bg-surface p-5 text-left hover:border-accent focus-visible:outline-2 focus-visible:outline-accent"
              >
                <span className="flex items-center gap-2 text-[13px] font-medium text-muted">
                  <Dot color={course?.color} />
                  {[course?.code || course?.name || "No course", date].filter(Boolean).join(" · ")}
                </span>
                <span className="mt-3 block truncate text-[17px] leading-[22px] font-semibold">{exam.name}</span>
                <span className="mt-1 block text-[13px] text-muted">
                  {isReady ? contents.join(" · ") : exam.sources ? plural(exam.sources, "source") : "Empty"}
                </span>
                <span className="mt-3 flex items-center justify-between border-t border-line pt-3 text-[13px]">
                  <span className={`rounded-md px-2 py-1 font-medium ${isReady ? "bg-accent-soft text-accent" : "bg-canvas text-muted"}`}>{isReady ? "Ready to study" : "Nothing to practice yet"}</span>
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
