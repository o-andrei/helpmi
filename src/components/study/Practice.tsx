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
import { Feedback } from "./Feedback";
import { Rich } from "./Rich";

export interface Outcome {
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
function useKeys(submit: () => void) {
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

const Bar = ({ done, total }: { done: number; total: number }) => (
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
      setOutcomes([...outcomes, { question, drawing, response, isRight }]);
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
    next(tries === 0 ? [...outcomes, { question, drawing, response, isRight }] : outcomes, queue.length + Number(!isRight && tries < MAX_TRIES));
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
          {question.figure && <Figure block={question.figure} env={drawing.env} />}
          <Answer question={question} drawing={drawing} response={response} onChange={setResponse} marks={isChecked ? (result?.parts ?? []) : null} />
        </div>
        {hints > 0 && !isChecked && (
          <ul className="flex flex-col gap-1 text-[15px] leading-6 text-muted">
            {question.hints.slice(0, hints).map((hint, i) => <li key={i}>Hint: <Rich text={hint} env={drawing.env} /></li>)}
          </ul>
        )}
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

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

/** Like the real thing: any order, no feedback, and the clock hands it in. */
export function TimedTest({ examId, questions, minutes, onDone, onClose }: { examId: string; questions: Question[]; minutes: number; onDone: (outcomes: Outcome[]) => void; onClose: () => void }) {
  const { db } = useStore();
  const { busy, error, run } = useTask();
  const [attempts] = useState(() => questions.map((q) => start(q)));
  const [responses, setResponses] = useState<Response[]>(() => questions.map((q) => emptyResponse(q)));
  const [index, setIndex] = useState(0);
  const [end] = useState(() => Date.now() + minutes * 60_000);
  const [now, setNow] = useState(() => Date.now());
  const left = Math.max(0, Math.round((end - now) / 1000));
  const { question, drawing } = attempts[index];

  const handIn = () =>
    run(async () => {
      const outcomes = attempts.map((a, i) => ({ ...a, response: responses[i], isRight: grade(a.question, a.drawing.env, responses[i])?.isRight ?? false }));
      for (const o of outcomes) await recordReview(db, examId, o.question.id, o.isRight ? "good" : "again", new Date());
      onDone(outcomes);
    });
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, []);
  const isOver = left === 0;
  useEffect(() => {
    if (isOver) void handIn();
    // The answers at that moment count, and it happens once.
  }, [isOver]);
  const isLast = index === attempts.length - 1;
  const box = useKeys(() => !isLast && setIndex(index + 1));
  const answered = attempts.filter((a, i) => isAnswered(a.question, responses[i])).length;

  return (
    <Card className="overflow-hidden">
      <Bar done={answered} total={attempts.length} />
      <form
        ref={box}
        onSubmit={(event) => {
          event.preventDefault();
          if (!isLast) setIndex(index + 1);
        }}
        className="flex flex-col gap-5 p-6"
      >
        <div className="flex items-center justify-between text-sm text-muted">
          <span>{answered} of {attempts.length} answered</span>
          <span role="timer" className={`text-[17px] font-semibold ${left < 60 ? "text-danger" : "text-ink"}`}>{clock(left)}</span>
        </div>
        <div role="group" aria-label="Questions" className="flex flex-wrap gap-1">
          {attempts.map((a, i) => (
            <button key={i} type="button" aria-label={`Question ${i + 1}${isAnswered(a.question, responses[i]) ? ", answered" : ""}`} aria-current={i === index ? "step" : undefined} onClick={() => setIndex(i)} className={`size-8 rounded border text-sm focus-visible:outline-2 focus-visible:outline-accent aria-[current=step]:border-accent aria-[current=step]:font-semibold ${isAnswered(a.question, responses[i]) ? "border-line bg-accent-soft text-accent" : "border-line text-muted"}`}>
              {i + 1}
            </button>
          ))}
        </div>
        <div key={index} className="flex flex-col gap-5">
          {question.figure && <Figure block={question.figure} env={drawing.env} />}
          <Answer question={question} drawing={drawing} response={responses[index]} onChange={(r) => setResponses(responses.map((old, i) => (i === index ? r : old)))} marks={null} />
        </div>
        <ErrorText>{error}</ErrorText>
        <div className="flex items-center gap-3">
          <Button disabled={index === 0} onClick={() => setIndex(index - 1)}>Back</Button>
          <Button type="submit" disabled={isLast}>Next</Button>
          <Button className="ml-auto" onClick={onClose}>Leave without a score</Button>
          <Button kind="primary" disabled={busy} onClick={handIn}>Hand in</Button>
        </div>
      </form>
    </Card>
  );
}

export function Results({ outcomes, minutes, onAgain, onClose, onLog }: { outcomes: Outcome[]; minutes: number; onAgain: (questions: Question[]) => void; onClose: () => void; onLog: () => Promise<void> }) {
  const { busy, error, run } = useTask();
  const [isLogged, setIsLogged] = useState(false);
  const right = outcomes.filter((o) => o.isRight).length;
  const missed = outcomes.filter((o) => !o.isRight);
  return (
    <Card className="flex flex-col gap-5 p-6">
      <div>
        <p className="text-2xl leading-8 font-semibold">{right} of {outcomes.length} right</p>
        <p className="mt-1 text-[15px] text-muted">{missed.length ? "The ones you missed come back tomorrow" : "All of them come back in a few days"}</p>
      </div>
      <div className="flex gap-3">
        <Button kind="primary" onClick={onClose}>Done</Button>
        {missed.length > 0 && <Button onClick={() => onAgain(missed.map((o) => o.question))}>Practice the {missed.length} you missed</Button>}
        <Button
          disabled={busy || isLogged}
          onClick={() =>
            run(async () => {
              await onLog();
              setIsLogged(true);
            })
          }
        >
          {isLogged ? "Added to your study log" : `Add ${minutes} min to study log`}
        </Button>
      </div>
      <ErrorText>{error}</ErrorText>
      {missed.length > 0 && (
        <ul className="flex flex-col divide-y divide-line border-t border-line">
          {missed.map(({ question, drawing }) => (
            <li key={question.id} className="flex flex-col gap-3 py-4">
              <p className="text-[15px] leading-6 font-medium whitespace-pre-wrap"><Rich text={question.prompt.replace(/\[\[.+?\]\]/g, "____")} env={drawing.env} /></p>
              {question.type === "choice" && <p className="text-[15px]"><span className="text-muted">Answer: </span>{question.answers.map((i) => question.choices[i]).join(", ")}</p>}
              <Feedback question={question} drawing={drawing} isRight={null} />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
