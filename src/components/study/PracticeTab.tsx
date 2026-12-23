import { useState } from "react";
import { planFor, type Review, topicScores } from "../../study/schedule";
import type { Question } from "../../study/types";
import { editWritten, toWritten } from "../../study/write";
import { shuffled } from "../../study/grade";
import { useTask } from "../../app/useTask";
import { Button, Card, Dialog, Empty, ErrorText, Field, fieldClass, Section } from "../ui";
import { RowButton } from "./CardsTab";
import { TYPE_LABELS } from "./Make";
import { Rich } from "./Rich";

export interface Session {
  kind: "practice" | "test";
  questions: Question[];
  minutes: number;
}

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

type Props = { questions: Question[]; examDate: string | null; reviews: ReadonlyMap<string, Review>; onStart: (session: Session) => void; onChange: (change: (questions: Question[]) => Question[]) => void };

export function PracticeTab({ questions, examDate, reviews, onStart, onChange }: Props) {
  const [test, setTest] = useState({ count: null as number | null, minutes: 30 });
  const [editing, setEditing] = useState<Question>();
  if (!questions.length) return <Empty>No questions yet. Copy the practice prompt above, or write your own.</Empty>;

  const { due, fresh, daysLeft } = planFor(questions, reviews, examDate, new Date());
  const today = [...due, ...fresh];
  const topics = topicScores(questions, reviews);
  const practice = (chosen: Question[]) => onStart({ kind: "practice", questions: chosen, minutes: 0 });
  const inTopic = (topic: string) => questions.filter((q) => (q.topic || "No topic").toLowerCase() === topic.toLowerCase());
  // An open answer cannot be marked for you, so it does not fit a scored test.
  const testable = questions.filter((q) => q.type !== "open");
  const count = Math.min(testable.length, Math.max(1, Math.floor(test.count ?? 20) || 1));
  const minutes = Math.min(300, Math.max(1, test.minutes || 1));

  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-2 gap-4">
        <Card className="flex flex-col items-start gap-3 p-5">
          <div>
            <h3 className="text-[17px] leading-6 font-semibold">{today.length ? "Today’s practice" : "Done for today"}</h3>
            <p className="text-sm text-muted">
              {today.length ? [due.length && `${due.length} to review`, fresh.length && `${fresh.length} new`].filter(Boolean).join(", ") : "What you missed comes back tomorrow"}
              {daysLeft !== null && ` · ${daysText(daysLeft)}`}
            </p>
          </div>
          <div className="mt-auto flex gap-3">
            <Button kind="primary" disabled={!today.length} onClick={() => practice(today)}>Start practice</Button>
            <Button onClick={() => practice(shuffled(questions))}>All {questions.length}, mixed</Button>
          </div>
        </Card>
        <Card className="flex flex-col items-start gap-3 p-5">
          <div>
            <h3 className="text-[17px] leading-6 font-semibold">Timed test</h3>
            <p className="text-sm text-muted">Answers and score come at the end</p>
          </div>
          <div className="mt-auto flex items-end gap-3">
            <Field label="Questions"><input type="number" min="1" max={testable.length} className={`${fieldClass} w-24`} value={(test.count ?? Math.min(20, testable.length)) || ""} onChange={(e) => setTest({ ...test, count: Number(e.target.value) })} /></Field>
            <Field label="Minutes"><input type="number" min="1" max="300" className={`${fieldClass} w-24`} value={test.minutes || ""} onChange={(e) => setTest({ ...test, minutes: Number(e.target.value) })} /></Field>
            <Button className="shrink-0" disabled={!testable.length} onClick={() => onStart({ kind: "test", questions: shuffled(testable).slice(0, count), minutes })}>Start test</Button>
          </div>
        </Card>
      </div>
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
            {questions.map((q) => (
              <li key={q.id} className="flex items-center gap-4 px-5 py-2 text-[15px] leading-6">
                <span className="w-24 shrink-0 text-sm text-muted">{TYPE_LABELS[q.type]}</span>
                <span className="min-w-0 flex-1 truncate"><Rich text={q.prompt.replace(/\[\[.+?\]\]/g, "____").replace(/\{\{.+?\}\}/g, "#")} /></span>
                <span className="shrink-0">
                  <RowButton label={`Edit question: ${q.prompt}`} onClick={() => setEditing(q)}>Edit</RowButton>
                  <RowButton danger label={`Delete question: ${q.prompt}`} onClick={() => onChange((all) => all.filter((o) => o.id !== q.id))}>Delete</RowButton>
                </span>
              </li>
            ))}
          </ul>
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
