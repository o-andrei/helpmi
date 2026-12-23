import { useState } from "react";
import type { Go } from "../app/routes";
import { useQuery, useStore } from "../app/store";
import { useTask } from "../app/useTask";
import { complete, loadAiConfig } from "../ai/client";
import { buildStudyPrompt, parseStudySet } from "../ai/studySet";
import { ExamForm } from "../components/ExamForm";
import { MaterialBucket } from "../components/MaterialBucket";
import { StudyTools } from "../components/StudyTools";
import { Button, Dot, ErrorText, PageHeader } from "../components/ui";
import { listCourses } from "../db/courses";
import { getStudySet, listExams, listMaterials, saveStudySet } from "../db/exams";
import { http } from "../http";

export function ExamDetail({ examId, go }: { examId: string; go: Go }) {
  const { db, changed } = useStore();
  const { busy, error, run } = useTask();
  const [editing, setEditing] = useState(false);
  const exam = useQuery(listExams)?.find((e) => e.id === examId);
  const courses = useQuery(listCourses);
  const materials = useQuery((d) => listMaterials(d, examId), examId);
  const studySet = useQuery((d) => getStudySet(d, examId), examId);
  if (!exam || !courses || !materials || studySet === undefined) return null;
  const course = courses.find((c) => c.id === exam.courseId);

  const generate = () =>
    run(async () => {
      const prompt = buildStudyPrompt(exam.name, materials);
      await saveStudySet(db, examId, parseStudySet(await complete(await loadAiConfig(db, http), prompt, http)));
      changed();
    });

  return (
    <>
      <p className="mb-1 flex items-center gap-2 text-sm font-medium text-muted">
        <Dot color={course?.color} />
        {course?.code || course?.name || "No course"}
      </p>
      <PageHeader
        title={exam.name}
        subtitle={exam.examDate ? new Date(`${exam.examDate}T12:00`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" }) : undefined}
      >
        <Button onClick={() => setEditing(true)}>Edit exam</Button>
        <Button kind="primary" disabled={busy || !materials.length} onClick={generate}>
          {busy ? "Building your study set…" : studySet ? "Make a new study set" : "Generate study set"}
        </Button>
      </PageHeader>
      <div className="flex max-w-[1200px] flex-col gap-7">
        {busy && (
          <p role="status" className="text-sm text-muted">
            This can take a minute or two. You can use the rest of Helpmi while it works.
          </p>
        )}
        <ErrorText>{error}</ErrorText>
        {studySet && <StudyTools key={JSON.stringify(studySet)} set={studySet} />}
        <div className="grid grid-cols-2 items-start gap-5">
          <MaterialBucket
            examId={examId}
            bucket="lecture"
            title="Lecture & lesson material"
            about="Slides, notes and readings decide what is covered."
            items={materials.filter((m) => m.bucket === "lecture")}
          />
          <MaterialBucket
            examId={examId}
            bucket="practice"
            title="Practice exams"
            about="Past exams set the style and difficulty of questions."
            items={materials.filter((m) => m.bucket === "practice")}
          />
        </div>
      </div>
      {editing && <ExamForm exam={exam} onSaved={() => setEditing(false)} onClose={() => setEditing(false)} onDeleted={() => go({ screen: "exams" })} />}
    </>
  );
}
