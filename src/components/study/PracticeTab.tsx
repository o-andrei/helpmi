import { useState } from "react";
import { planFor, type Review, topicScores } from "../../study/schedule";
import type { TestSettings } from "../../study/mockTest";
import type { Question } from "../../study/types";
import { editWritten, toWritten } from "../../study/write";
import { shuffled } from "../../study/grade";
import { useTask } from "../../app/useTask";
import { Button, Card, Dialog, Empty, ErrorText, fieldClass, Section } from "../ui";
import { RowButton } from "./CardsTab";
import { TYPE_LABELS } from "./AskAi";
import { Rich } from "./Rich";
import { TestBuilder } from "./TestBuilder";

export type Session = { kind: "practice"; questions: Question[] } | { kind: "test"; questions: Question[]; settings: TestSettings };

function QuestionForm({ question, onSave, onClose }: { question: Question; onSave: (question: Question) => void; onClose: () => void }) {
  const { error, run } = useTask();
  const [text, setText] = useState(() => toWritten(question));
  return (
    <Dialog wide title="Edit question" onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void run(async () => onSave(editWritten(question, text)));
        }}
        className="flex flex-col gap-4"
      >
        <textarea aria-label="Question" rows={12} className={`${fieldClass} font-mono text-sm`} value={text} onChange={(e) => setText(e.target.value)} />
        <div className="flex items-center justify-end gap-3">
          <span className="mr-auto"><ErrorText>{error}</ErrorText></span>
          <Button onClick={onClose}>Cancel</Button>
          <Button kind="primary" type="submit">Save</Button>
        </div>
      </form>
    </Dialog>
  );
}

const daysText = (days: number) => (days === 0 ? "The exam is today" : days === 1 ? "The exam is tomorrow" : `${days} days until the exam`);

/** Enough to look through. A large set would make the page slow to open. */
const SHOWN = 50;

type Props = { questions: Question[]; examDate: string | null; reviews: ReadonlyMap<string, Review>; onStart: (session: Session) => void; onChange: (change: (questions: Question[]) => Question[]) => void };

export function PracticeTab({ questions, examDate, reviews, onStart, onChange }: Props) {
  const [showsAll, setShowsAll] = useState(false);
  const [editing, setEditing] = useState<Question>();
  if (!questions.length) return <Empty>No questions yet</Empty>;

  const { due, fresh, daysLeft } = planFor(questions, reviews, examDate, new Date());
  const today = [...due, ...fresh];
  const topics = topicScores(questions, reviews);
  const practice = (chosen: Question[]) => onStart({ kind: "practice", questions: chosen });
  const inTopic = (topic: string) => questions.filter((q) => (q.topic || "No topic").toLowerCase() === topic.toLowerCase());

  return (
    <div className="flex flex-col gap-6">
      <Card className="flex items-center justify-between gap-6 p-5">
        <div>
          <h3 className="text-[17px] leading-6 font-semibold">{today.length ? "Today’s practice" : "Done for today"}</h3>
          <p className="text-sm text-muted">
            {today.length ? [due.length && `${due.length} to review`, fresh.length && `${fresh.length} new`].filter(Boolean).join(", ") : "What you missed comes back tomorrow"}
            {daysLeft !== null && ` · ${daysText(daysLeft)}`}
          </p>
        </div>
        <div className="flex shrink-0 gap-3">
          <Button kind="primary" disabled={!today.length} onClick={() => practice(today)}>Start practice</Button>
          <Button onClick={() => practice(shuffled(questions))}>All {questions.length}, mixed</Button>
        </div>
      </Card>
      <TestBuilder questions={questions} reviews={reviews} onStart={(chosen, settings) => onStart({ kind: "test", questions: chosen, settings })} />
      <Section title="Topics" aside="Weakest first">
        <Card>
          <ul className="divide-y divide-line">
            {topics.map((t) => (
              <li key={t.topic} className="grid grid-cols-[minmax(0,1fr)_160px_120px_auto] items-center gap-4 px-5 py-2 text-[15px]">
                <span className="truncate font-medium"><Rich text={t.topic} /></span>
                <span aria-hidden="true" className="h-1.5 rounded bg-line"><span className="block h-full rounded bg-accent" style={{ width: `${t.total ? (t.right / t.total) * 100 : 0}%` }} /></span>
                <span className="text-sm text-muted">{t.total ? `${Math.round((t.right / t.total) * 100)}% right` : "Not tried yet"}</span>
                <Button small aria-label={`Practice ${t.topic}`} onClick={() => practice(shuffled(inTopic(t.topic)))}>Practice</Button>
              </li>
            ))}
          </ul>
        </Card>
      </Section>
      <Section title="Questions" aside={`${questions.length} in this set`}>
        <Card>
          <ul className="divide-y divide-line">
            {(showsAll ? questions : questions.slice(0, SHOWN)).map((q) => (
              <li key={q.id} className="flex items-center gap-4 px-5 py-2 text-[15px] leading-6">
                <span className="w-24 shrink-0 text-sm text-muted">{TYPE_LABELS[q.type]}</span>
                <span className="min-w-0 flex-1 truncate"><Rich text={q.prompt.replace(/\[\[.+?\]\]/g, "____").replace(/\{\{(?!\{).+?\}\}/g, "#")} /></span>
                <span className="shrink-0">
                  <RowButton label={`Edit question: ${q.prompt}`} onClick={() => setEditing(q)}>Edit</RowButton>
                  <RowButton danger label={`Delete question: ${q.prompt}`} onClick={() => onChange((all) => all.filter((o) => o.id !== q.id))}>Delete</RowButton>
                </span>
              </li>
            ))}
          </ul>
          {!showsAll && questions.length > SHOWN && <div className="border-t border-line px-5 py-3"><Button small onClick={() => setShowsAll(true)}>Show all {questions.length}</Button></div>}
        </Card>
      </Section>
      {editing && (
        <QuestionForm
          question={editing}
          onClose={() => setEditing(undefined)}
          onSave={(question) => {
            onChange((all) => all.map((q) => (q.id === question.id ? question : q)));
            setEditing(undefined);
          }}
        />
      )}
    </div>
  );
}
