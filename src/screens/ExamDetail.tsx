import { useState } from "react";
import type { Go } from "../app/routes";
import { useQuery, useStore } from "../app/store";
import { useTask } from "../app/useTask";
import { ExamForm } from "../components/ExamForm";
import { MaterialBucket } from "../components/MaterialBucket";
import { CardsTab, NotesTab, RowButton } from "../components/study/CardsTab";
import { LessonView } from "../components/study/LessonView";
import { Make } from "../components/study/Make";
import { MapTab } from "../components/study/MapTab";
import { type Outcome, Practice, Results, TimedTest } from "../components/study/Practice";
import { PracticeTab, type Session } from "../components/study/PracticeTab";
import { Rich } from "../components/study/Rich";
import { Button, Card, Dot, Empty, ErrorText, PageHeader, Segmented } from "../components/ui";
import { listCourses } from "../db/courses";
import { type Exam, getStudySet, listExams, listMaterials, updateStudySet } from "../db/exams";
import { listReviews } from "../db/reviews";
import { logSession } from "../db/sessions";
import { toLocalDate } from "../domain/due";
import { isEmpty } from "../study/read";
import type { Lesson, StudySet } from "../study/types";

const TABS = [
  ["practice", "Practice"],
  ["lessons", "Interactive"],
  ["cards", "Cards"],
  ["notes", "Notes"],
  ["map", "Map"],
  ["material", "Material"],
] as const;
type Tab = (typeof TABS)[number][0];
const NO_MAP = { nodes: [], links: [] };

/** One sitting: the questions, then how it went. */
function Sitting({ exam, first, onClose }: { exam: Exam; first: Session; onClose: () => void }) {
  const { db, changed } = useStore();
  const [session, setSession] = useState(first);
  const [startedAt, setStartedAt] = useState(() => Date.now());
  const [done, setDone] = useState<{ outcomes: Outcome[]; minutes: number }>();
  const finish = (outcomes: Outcome[]) => {
    setDone({ outcomes, minutes: Math.max(1, Math.round((Date.now() - startedAt) / 60_000)) });
    changed();
  };
  const close = () => {
    changed();
    onClose();
  };
  if (done) {
    const right = done.outcomes.filter((o) => o.isRight).length;
    return (
      <Results
        {...done}
        onClose={close}
        onAgain={(questions) => {
          setSession({ kind: "practice", questions, minutes: 0 });
          setStartedAt(Date.now());
          setDone(undefined);
        }}
        onLog={async () => {
          await logSession(db, { date: toLocalDate(new Date()), courseId: exam.courseId, minutes: done.minutes, learned: "", practiced: `${exam.name}: ${right} of ${done.outcomes.length} right` });
          changed();
        }}
      />
    );
  }
  return session.kind === "test" ? (
    <TimedTest examId={exam.id} questions={session.questions} minutes={session.minutes} onDone={finish} onClose={close} />
  ) : (
    <Practice examId={exam.id} questions={session.questions} onDone={finish} onClose={close} />
  );
}

function LessonList({ lessons, onOpen, onDelete }: { lessons: Lesson[]; onOpen: (lesson: Lesson) => void; onDelete: (lesson: Lesson) => void }) {
  if (!lessons.length) return <Empty>No interactive lessons yet. Copy the lesson prompt above into any AI app, then paste its answer back.</Empty>;
  return (
    <Card>
      <ul className="divide-y divide-line">
        {lessons.map((lesson) => (
          <li key={lesson.id} className="flex items-center gap-4 px-5 py-4">
            <span className="min-w-0 flex-1">
              <span className="block text-[17px] leading-6 font-semibold"><Rich text={lesson.title} /></span>
              <span className="block text-sm text-muted"><Rich text={lesson.summary} /></span>
            </span>
            <RowButton danger label={`Delete lesson ${lesson.title}`} onClick={() => onDelete(lesson)}>Delete</RowButton>
            <Button kind="primary" aria-label={`Open ${lesson.title}`} onClick={() => onOpen(lesson)}>Open</Button>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export function ExamDetail({ examId, go }: { examId: string; go: Go }) {
  const { db, changed } = useStore();
  const { error, run } = useTask();
  const [editing, setEditing] = useState(false);
  const [tab, setTab] = useState<Tab>("practice");
  const [session, setSession] = useState<Session>();
  const [lesson, setLesson] = useState<Lesson>();
  const [isAdding, setIsAdding] = useState(false);
  const exam = useQuery(listExams)?.find((e) => e.id === examId);
  const courses = useQuery(listCourses);
  const materials = useQuery((d) => listMaterials(d, examId), examId);
  const set = useQuery((d) => getStudySet(d, examId), examId);
  const allReviews = useQuery(listReviews);
  if (!exam || !courses || !materials || !set || !allReviews) return null;
  const course = courses.find((c) => c.id === exam.courseId);
  const reviews = new Map(allReviews.filter((r) => r.examId === examId).map((r) => [r.itemId, r]));
  const change = (update: (set: StudySet) => StudySet) =>
    void run(async () => {
      await updateStudySet(db, examId, update);
      changed();
    });
  const showsMake = isAdding || isEmpty(set);

  return (
    <>
      <p className="mb-1 flex items-center gap-2 text-sm font-medium text-muted">
        <Dot color={course?.color} />
        {course?.code || course?.name || "No course"}
      </p>
      <PageHeader title={exam.name} subtitle={exam.examDate ? new Date(`${exam.examDate}T12:00`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" }) : undefined}>
        {!session && (
          <>
            <Button onClick={() => setEditing(true)}>Edit set</Button>
            {!isEmpty(set) && <Button aria-expanded={isAdding} onClick={() => setIsAdding(!isAdding)}>{isAdding ? "Close" : "Add to this set"}</Button>}
          </>
        )}
      </PageHeader>
      {session ? (
        <div className="max-w-[820px]">
          <Sitting exam={exam} first={session} onClose={() => setSession(undefined)} />
        </div>
      ) : (
        <div className="flex max-w-[1200px] flex-col gap-5">
          {showsMake && (
            <Make
              examId={examId}
              name={exam.name}
              materials={materials}
              onAdded={(added) => {
                setIsAdding(false);
                setLesson(undefined);
                setTab(added.lessons.length ? "lessons" : added.questions.length ? "practice" : added.flashcards.length ? "cards" : added.notes.length ? "notes" : "map");
              }}
            />
          )}
          <div className="self-start">
            <Segmented label="Study tools" options={TABS} value={tab} onChange={setTab} />
          </div>
          <ErrorText>{error}</ErrorText>
          {tab === "practice" && <PracticeTab questions={set.questions} examDate={exam.examDate} reviews={reviews} onStart={setSession} onChange={(update) => change((s) => ({ ...s, questions: update(s.questions) }))} />}
          {tab === "lessons" &&
            (lesson ? (
              <LessonView key={lesson.id} lesson={lesson} onClose={() => setLesson(undefined)} />
            ) : (
              <LessonList lessons={set.lessons} onOpen={setLesson} onDelete={({ id }) => change((s) => ({ ...s, lessons: s.lessons.filter((l) => l.id !== id) }))} />
            ))}
          {tab === "cards" && <CardsTab examId={examId} examDate={exam.examDate} cards={set.flashcards} reviews={reviews} onChange={(update) => change((s) => ({ ...s, flashcards: update(s.flashcards) }))} />}
          {tab === "notes" && <NotesTab notes={set.notes} onChange={(update) => change((s) => ({ ...s, notes: update(s.notes) }))} />}
          {tab === "map" && <MapTab map={set.conceptMap ?? NO_MAP} onChange={(update) => change((s) => ({ ...s, conceptMap: update(s.conceptMap ?? NO_MAP) }))} />}
          {tab === "material" && (
            <div className="grid grid-cols-2 items-start gap-5">
              <MaterialBucket examId={examId} bucket="lecture" title="Lecture & lesson material" about="Slides, notes and readings decide what is covered." items={materials.filter((m) => m.bucket === "lecture")} />
              <MaterialBucket examId={examId} bucket="practice" title="Practice exams" about="Past exams set the style and difficulty of questions." items={materials.filter((m) => m.bucket === "practice")} />
            </div>
          )}
        </div>
      )}
      {editing && <ExamForm exam={exam} onSaved={() => setEditing(false)} onClose={() => setEditing(false)} onDeleted={() => go({ screen: "exams" })} />}
    </>
  );
}
