import { useState } from "react";
import type { Go } from "../app/routes";
import { useQuery, useStore } from "../app/store";
import { useTask } from "../app/useTask";
import { ExamForm } from "../components/ExamForm";
import { MaterialBucket } from "../components/MaterialBucket";
import { AskAi, type OnAdded } from "../components/study/AskAi";
import { CardsTab, NotesTab, RowButton } from "../components/study/CardsTab";
import { LessonView } from "../components/study/LessonView";
import { Make } from "../components/study/Make";
import { MapTab } from "../components/study/MapTab";
import { MockTest, Results } from "../components/study/MockTest";
import { type Outcome, Practice } from "../components/study/Practice";
import { PracticeTab, type Session } from "../components/study/PracticeTab";
import { Rich } from "../components/study/Rich";
import { Button, Card, Dot, Empty, ErrorText, Field, fieldClass, PageHeader, Segmented } from "../components/ui";
import { listCourses } from "../db/courses";
import { type Exam, getStudySet, listExams, listMaterials, updateStudySet } from "../db/exams";
import { listReviews } from "../db/reviews";
import { logSession } from "../db/sessions";
import { toLocalDate } from "../domain/due";
import { isEmpty } from "../study/read";
import { type Kind, moreIdeas, moreParts } from "../study/prompts";
import type { Lesson, Question, StudySet } from "../study/types";

const TABS = [
  ["practice", "Practice Questions"],
  ["lessons", "Lessons"],
  ["cards", "Cards"],
  ["notes", "Notes"],
  ["map", "Map"],
  ["material", "Material"],
] as const;
type Tab = (typeof TABS)[number][0];
const NO_MAP = { nodes: [], links: [] };

/** One sitting: the questions, then how it went. */
function Sitting({ exam, first, pool, onClose }: { exam: Exam; first: Session; pool: Question[]; onClose: () => void }) {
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
          setSession({ kind: "practice", questions });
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
    <MockTest examId={exam.id} questions={session.questions} pool={pool} settings={session.settings} onDone={finish} onClose={close} />
  ) : (
    <Practice examId={exam.id} questions={session.questions} onDone={finish} onClose={close} />
  );
}

function LessonList({ lessons, onOpen, onDelete }: { lessons: Lesson[]; onOpen: (lesson: Lesson) => void; onDelete: (lesson: Lesson) => void }) {
  if (!lessons.length) return <Empty>No lessons yet</Empty>;
  return (
    <Card>
      <ul className="divide-y divide-line">
        {lessons.map((lesson) => (
          <li key={lesson.id} className="flex items-center gap-4 px-5 py-4">
            <span className="min-w-0 flex-1">
              <span className="block text-[17px] leading-6 font-semibold"><Rich text={lesson.title} /></span>
              <span className="block text-sm text-muted">{lesson.sections.length} {lesson.sections.length === 1 ? "part" : "parts"}{lesson.summary && " · "}<Rich text={lesson.summary} /></span>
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
  const [lessonId, setLessonId] = useState<string>();
  const [wish, setWish] = useState("");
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
  const lesson = set.lessons.find((l) => l.id === lessonId);
  const onAdded: OnAdded = (more, now) => {
    setIsAdding(false);
    setWish("");
    // Parts that joined the open lesson show there. Anything else is easier to find in its list.
    const grown = now.lessons.find((l) => l.id === lessonId);
    if (!grown || grown.sections.length === lesson?.sections.length) setLessonId(undefined);
    setTab(more.lessons.length ? "lessons" : more.questions.length ? "practice" : more.flashcards.length ? "cards" : more.notes.length ? "notes" : "map");
  };
  const askFor = (kind: Kind, more?: (kind: Kind) => string) => <AskAi examId={examId} name={exam.name} materials={materials} kinds={[kind]} more={more} onAdded={onAdded} />;
  /** An empty tab offers its own prompt, unless the box with all of them is open. */
  const askWhenEmpty = (kind: Kind, hasNone: boolean) => hasNone && !showsMake && <Card className="px-5 py-2">{askFor(kind)}</Card>;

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
          <Sitting exam={exam} first={session} pool={set.questions} onClose={() => setSession(undefined)} />
        </div>
      ) : (
        <div className="flex max-w-[1200px] flex-col gap-5">
          {showsMake && (
            <Make
              examId={examId}
              name={exam.name}
              materials={materials}
              set={set}
              onAdded={onAdded}
            />
          )}
          <div className="self-start">
            <Segmented label="Study tools" options={TABS} value={tab} onChange={setTab} />
          </div>
          <ErrorText>{error}</ErrorText>
          {tab === "practice" && askWhenEmpty("practice", !set.questions.length)}
          {tab === "practice" && <PracticeTab questions={set.questions} examDate={exam.examDate} reviews={reviews} onStart={setSession} onChange={(update) => change((s) => ({ ...s, questions: update(s.questions) }))} />}
          {tab === "lessons" && askWhenEmpty("lesson", !set.lessons.length)}
          {tab === "lessons" &&
            (lesson ? (
              <LessonView
                key={lesson.id}
                lesson={lesson}
                onClose={() => setLessonId(undefined)}
                addParts={
                  <div className="divide-y divide-line">
                    <div className="py-3">
                      <Field label="What should the new parts cover?">
                        <input className={fieldClass} placeholder={lesson.next?.join(", ") || "More example problems, a topic that is missing…"} value={wish} onChange={(e) => setWish(e.target.value)} />
                      </Field>
                    </div>
                    {askFor("lesson", () => moreParts(lesson, wish))}
                  </div>
                }
              />
            ) : (
              <LessonList lessons={set.lessons} onOpen={({ id }) => setLessonId(id)} onDelete={({ id }) => change((s) => ({ ...s, lessons: s.lessons.filter((l) => l.id !== id) }))} />
            ))}
          {tab === "cards" && <CardsTab examId={examId} examDate={exam.examDate} cards={set.flashcards} reviews={reviews} onChange={(update) => change((s) => ({ ...s, flashcards: update(s.flashcards) }))} />}
          {tab === "notes" && <NotesTab notes={set.notes} onChange={(update) => change((s) => ({ ...s, notes: update(s.notes) }))} />}
          {tab === "map" && !showsMake && <Card className="px-5 py-2">{askFor("map", () => moreIdeas(set.conceptMap))}</Card>}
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
