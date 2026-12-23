import { type FormEvent, useEffect, useRef, useState } from "react";
import { useStore } from "../../app/store";
import { useTask } from "../../app/useTask";
import { recordReview } from "../../db/reviews";
import { draw, type Drawing, emptyResponse, grade, isAnswered, type Response } from "../../study/grade";
import type { Grade } from "../../study/schedule";
import type { Question } from "../../study/types";
import { Button, Card, ErrorText } from "../ui";
import { Answer } from "./Answer";
import { Figure } from "./Blocks";
import { Feedback, Hints } from "./Feedback";

export interface Outcome {
  /** As it is kept in the set. */
  source: Question;
  /** As it was asked, which may be another type. */
  question: Question;
  drawing: Drawing;
  response: Response;
  isRight: boolean;
}
interface Attempt {
  question: Question;
  drawing: Drawing;
  /** How many times it was asked in this session before. */
  tries: number;
}
const start = (question: Question, tries = 0): Attempt => ({ question, drawing: draw(question), tries });
const MAX_TRIES = 2;

/** Number keys pick an answer, and Enter goes on, wherever the focus is. */
export function useKeys(submit: () => void) {
  const box = useRef<HTMLFormElement>(null);
  const latest = useRef(submit);
  latest.current = submit;
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.metaKey || event.ctrlKey || event.altKey || document.querySelector("dialog[open]")) return;
      const target = event.target as HTMLElement;
      const isAnswerButton = target.dataset?.key !== undefined;
      if (event.key === "Enter" && (target === document.body || isAnswerButton)) {
        event.preventDefault();
        latest.current();
      } else if (/^[1-9]$/.test(event.key) && !target.matches?.("input, textarea, select")) {
        box.current?.querySelector<HTMLButtonElement>(`[data-key="${event.key}"]`)?.click();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
  return box;
}

export const Bar = ({ done, total }: { done: number; total: number }) => (
  <div role="progressbar" aria-label="Progress" aria-valuenow={done} aria-valuemin={0} aria-valuemax={total} className="h-1 bg-line">
    <div className="h-full bg-accent" style={{ width: `${(done / total) * 100}%` }} />
  </div>
);

/** Answers are checked one by one, and what was missed comes back before the end. */
export function Practice({ examId, questions, onDone, onClose }: { examId: string; questions: Question[]; onDone: (outcomes: Outcome[]) => void; onClose: () => void }) {
  const { db } = useStore();
  const { error, run } = useTask();
  const [queue, setQueue] = useState<Attempt[]>(() => questions.map((q) => start(q)));
  const [index, setIndex] = useState(0);
  const [response, setResponse] = useState<Response>(() => emptyResponse(questions[0]));
  const [hints, setHints] = useState(0);
  const [isChecked, setIsChecked] = useState(false);
  const [outcomes, setOutcomes] = useState<Outcome[]>([]);
  const { question, drawing, tries } = queue[index];
  const result = isChecked ? grade(question, drawing.env, response) : null;
  const needsRating = isChecked && question.type === "open";

  /** Only the first try counts. The next ones come right after seeing the answer. */
  const record = (mark: Grade) => {
    const isRight = mark !== "again";
    if (tries === 0) {
      setOutcomes([...outcomes, { source: question, question, drawing, response, isRight }]);
      void run(() => recordReview(db, examId, question.id, mark, new Date()));
    }
    if (!isRight && tries < MAX_TRIES) setQueue([...queue, start(question, tries + 1)]);
  };
  const check = () => {
    if (!isAnswered(question, response)) return;
    setIsChecked(true);
    const checked = grade(question, drawing.env, response);
    if (checked) record(!checked.isRight ? "again" : hints > 0 ? "hard" : "good");
  };
  const next = (all: Outcome[] = outcomes, length = queue.length) => {
    if (index + 1 >= length) return onDone(all);
    setIndex(index + 1);
    setResponse(emptyResponse(queue[index + 1]?.question ?? question));
    setHints(0);
    setIsChecked(false);
  };
  const rate = (mark: Grade) => {
    record(mark);
    const isRight = mark !== "again";
    next(tries === 0 ? [...outcomes, { source: question, question, drawing, response, isRight }] : outcomes, queue.length + Number(!isRight && tries < MAX_TRIES));
  };
  /** Gives up on it, which counts as not knowing. */
  const showAnswer = () => {
    setIsChecked(true);
    if (question.type !== "open") record("again");
  };
  const submit = () => (!isChecked ? check() : needsRating ? undefined : next());
  const box = useKeys(submit);

  return (
    <Card className="overflow-hidden">
      <Bar done={index + Number(isChecked)} total={queue.length} />
      <form
        ref={box}
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          submit();
        }}
        className="flex flex-col gap-5 p-6"
      >
        <div className="flex items-center justify-between text-sm text-muted">
          <span>
            Question {index + 1} of {queue.length}
            {question.topic && ` · ${question.topic}`}
            {tries > 0 && " · again"}
          </span>
          <button type="button" onClick={onClose} className="rounded px-1 hover:text-ink focus-visible:outline-2 focus-visible:outline-accent">Stop</button>
        </div>
        <div key={`${index}`} className="flex flex-col gap-5">
          {question.figure && <div className="max-w-xl"><Figure block={question.figure} env={drawing.env} /></div>}
          <Answer question={question} drawing={drawing} response={response} onChange={setResponse} marks={isChecked ? (result?.parts ?? []) : null} />
        </div>
        {!isChecked && <Hints question={question} drawing={drawing} count={hints} />}
        {isChecked && <Feedback question={question} drawing={drawing} isRight={result?.isRight ?? null} />}
        <ErrorText>{error}</ErrorText>
        <div className="flex items-center gap-3">
          {!isChecked && (
            <>
              <Button kind="primary" type="submit" disabled={!isAnswered(question, response)}>{question.type === "open" ? "Compare" : "Check"}</Button>
              {hints < question.hints.length && <Button onClick={() => setHints(hints + 1)}>{hints ? "Another hint" : "Hint"}</Button>}
              <Button onClick={showAnswer}>I don’t know</Button>
            </>
          )}
          {isChecked && !needsRating && <Button kind="primary" type="submit">{index + 1 === queue.length ? "See results" : "Next"}</Button>}
          {needsRating && (
            <>
              <span className="text-sm text-muted">How close were you?</span>
              <Button onClick={() => rate("again")}>Missed it</Button>
              <Button onClick={() => rate("hard")}>Partly</Button>
              <Button onClick={() => rate("good")}>Got it</Button>
            </>
          )}
        </div>
      </form>
    </Card>
  );
}
