import { useEffect, useState } from "react";
import { useStore } from "../../app/store";
import { useTask } from "../../app/useTask";
import { recordReview } from "../../db/reviews";
import { emptyResponse, givenAnswer, grade, isAnswered, type Response } from "../../study/grade";
import { ask, type TestSettings, topicOf } from "../../study/mockTest";
import type { Question } from "../../study/types";
import { Button, Card, ErrorText, Section, Segmented } from "../ui";
import { Answer } from "./Answer";
import { Figure } from "./Blocks";
import { Feedback, Hints } from "./Feedback";
import { Bar, type Outcome, useKeys } from "./Practice";
import { Rich } from "./Rich";

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
const promptOf = (question: Question) => question.prompt.replace(/\[\[.+?\]\]/g, "____");

interface Sheet {
  response: Response;
  hints: number;
  isChecked: boolean;
  /** What the student said about an answer only they can mark. */
  mark: boolean | null;
}

function Marking({ mark, onMark }: { mark: boolean | null; onMark: (isRight: boolean) => void }) {
  return (
    <div role="group" aria-label="Mark your answer" className="flex items-center gap-3">
      <span className="text-sm text-muted">Does yours say the same?</span>
      <Button small aria-pressed={mark === true} className="aria-pressed:border-good aria-pressed:bg-good-soft" onClick={() => onMark(true)}>Got it</Button>
      <Button small aria-pressed={mark === false} className="aria-pressed:border-danger aria-pressed:bg-danger-soft" onClick={() => onMark(false)}>Missed it</Button>
    </div>
  );
}

type Props = { examId: string; questions: Question[]; pool: Question[]; settings: Pick<TestSettings, "minutes" | "style" | "checks" | "hasHints">; onDone: (outcomes: Outcome[]) => void; onClose: () => void };

/** Like the real thing: any order, one sheet, and the clock hands it in. Checking on the way is up to the student. */
export function MockTest({ examId, questions, pool, settings, onDone, onClose }: Props) {
  const { db } = useStore();
  const { busy, error, run } = useTask();
  const [attempts] = useState(() => questions.map((source) => ({ source, ...ask(source, settings.style, pool) })));
  const [sheets, setSheets] = useState<Sheet[]>(() => attempts.map((a) => ({ response: emptyResponse(a.question), hints: 0, isChecked: false, mark: null })));
  const [index, setIndex] = useState(0);
  const [stage, setStage] = useState<"open" | "confirm" | "marking">("open");
  const [startedAt] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  const { question, drawing } = attempts[index];
  const sheet = sheets[index];
  const change = (i: number, patch: Partial<Sheet>) => setSheets((all) => all.map((s, j) => (j === i ? { ...s, ...patch } : s)));

  const passed = Math.max(0, Math.round((now - startedAt) / 1000));
  const left = settings.minutes === null ? null : Math.max(0, settings.minutes * 60 - passed);
  const isOver = left === 0;
  const has = (i: number) => isAnswered(attempts[i].question, sheets[i].response);
  const answered = attempts.filter((_, i) => has(i)).length;
  const toMark = attempts.flatMap((a, i) => (a.question.type === "open" && has(i) ? [i] : []));
  const unmarked = toMark.filter((i) => sheets[i].mark === null).length;

  const finish = () =>
    run(async () => {
      const outcomes = attempts.map((a, i) => ({ ...a, response: sheets[i].response, isRight: a.question.type === "open" ? sheets[i].mark === true : (grade(a.question, a.drawing.env, sheets[i].response)?.isRight ?? false) }));
      for (const [i, o] of outcomes.entries()) await recordReview(db, examId, o.source.id, !o.isRight ? "again" : sheets[i].hints ? "hard" : "good", new Date());
      onDone(outcomes);
    });
  const handIn = () => (unmarked ? setStage("marking") : void finish());
  useEffect(() => {
    if (stage === "marking") return;
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [stage]);
  useEffect(() => {
    if (isOver && stage !== "marking") handIn();
    // The answers at that moment count, and it happens once.
  }, [isOver]);

  const isLast = index === attempts.length - 1;
  const canCheck = settings.checks === "each" && !sheet.isChecked;
  const result = sheet.isChecked ? grade(question, drawing.env, sheet.response) : null;
  const goOn = () => {
    if (canCheck && has(index)) change(index, { isChecked: true });
    else if (!isLast) setIndex(index + 1);
  };
  const box = useKeys(() => stage !== "marking" && goOn());

  if (stage === "marking") {
    return (
      <Card className="flex flex-col gap-5 p-6">
        <div>
          <h2 className="text-xl leading-7 font-semibold">Mark your written answers</h2>
          <p className="mt-1 text-[15px] text-muted">Compare each one with a good answer</p>
        </div>
        <ul className="flex flex-col divide-y divide-line border-t border-line">
          {toMark.map((i) => (
            <li key={i} className="flex flex-col gap-3 py-4">
              <p className="text-[15px] leading-6 font-medium whitespace-pre-wrap"><Rich text={attempts[i].question.prompt} env={attempts[i].drawing.env} /></p>
              <p className="text-[15px] leading-6 whitespace-pre-wrap"><span className="text-muted">Your answer: </span>{givenAnswer(attempts[i].question, sheets[i].response)}</p>
              <Feedback isReview question={attempts[i].question} drawing={attempts[i].drawing} isRight={null} />
              <Marking mark={sheets[i].mark} onMark={(mark) => change(i, { mark })} />
            </li>
          ))}
        </ul>
        <ErrorText>{error}</ErrorText>
        <Button kind="primary" className="self-start" disabled={busy || unmarked > 0} onClick={finish}>{unmarked ? `${unmarked} left to mark` : "See results"}</Button>
      </Card>
    );
  }
  return (
    <Card className="overflow-hidden">
      <Bar done={answered} total={attempts.length} />
      <form
        ref={box}
        onSubmit={(event) => {
          event.preventDefault();
          goOn();
        }}
        className="flex flex-col gap-5 p-6"
      >
        <div className="flex items-center justify-between text-sm text-muted">
          <span>{answered} of {attempts.length} answered</span>
          <span role="timer" className={`text-[17px] font-semibold ${left !== null && left < 60 ? "text-danger" : "text-ink"}`}>{clock(left ?? passed)}</span>
        </div>
        <div role="group" aria-label="Questions" className="flex max-h-28 flex-wrap gap-1 overflow-y-auto p-0.5">
          {attempts.map((_, i) => (
            <button key={i} type="button" aria-label={`Question ${i + 1}${has(i) ? ", answered" : ""}`} aria-current={i === index ? "step" : undefined} onClick={() => setIndex(i)} className={`size-8 rounded border text-sm focus-visible:outline-2 focus-visible:outline-accent aria-[current=step]:border-accent aria-[current=step]:font-semibold ${has(i) ? "border-line bg-accent-soft text-accent" : "border-line text-muted"}`}>
              {i + 1}
            </button>
          ))}
        </div>
        <div key={index} className="flex flex-col gap-5">
          {question.figure && <div className="max-w-xl"><Figure block={question.figure} env={drawing.env} /></div>}
          <Answer question={question} drawing={drawing} response={sheet.response} onChange={(response) => change(index, { response })} marks={sheet.isChecked ? (result?.parts ?? []) : null} />
        </div>
        {!sheet.isChecked && <Hints question={question} drawing={drawing} count={sheet.hints} />}
        {sheet.isChecked && <Feedback question={question} drawing={drawing} isRight={result?.isRight ?? null} />}
        {sheet.isChecked && question.type === "open" && <Marking mark={sheet.mark} onMark={(mark) => change(index, { mark })} />}
        <ErrorText>{error}</ErrorText>
        <div className="flex items-center gap-3">
          <Button disabled={index === 0} onClick={() => setIndex(index - 1)}>Back</Button>
          {canCheck && <Button kind="primary" disabled={!has(index)} onClick={() => change(index, { isChecked: true })}>{question.type === "open" ? "Compare" : "Check"}</Button>}
          <Button disabled={isLast} onClick={() => setIndex(index + 1)}>Next</Button>
          {settings.hasHints && !sheet.isChecked && sheet.hints < question.hints.length && <Button onClick={() => change(index, { hints: sheet.hints + 1 })}>{sheet.hints ? "Another hint" : "Hint"}</Button>}
          <Button className="ml-auto" onClick={onClose}>Leave without a score</Button>
          {stage === "open" && <Button kind="primary" disabled={busy} onClick={() => (answered < attempts.length ? setStage("confirm") : handIn())}>Hand in</Button>}
        </div>
        {stage === "confirm" && (
          <div role="alert" className="flex items-center justify-between gap-3 rounded-md border border-line-strong bg-canvas p-3 text-[15px]">
            <span>{attempts.length - answered} without an answer</span>
            <span className="flex gap-2">
              <Button small onClick={() => { setStage("open"); setIndex(Math.max(0, attempts.findIndex((_, i) => !has(i)))); }}>Go back to {attempts.length - answered === 1 ? "it" : "them"}</Button>
              <Button small kind="primary" disabled={busy} onClick={handIn}>Hand in anyway</Button>
            </span>
          </div>
        )}
      </form>
    </Card>
  );
}

function byTopic(outcomes: Outcome[]) {
  const topics = new Map<string, { right: number; total: number }>();
  for (const { source, isRight } of outcomes) {
    const score = topics.get(topicOf(source)) ?? { right: 0, total: 0 };
    topics.set(topicOf(source), { right: score.right + Number(isRight), total: score.total + 1 });
  }
  return [...topics].sort(([, a], [, b]) => a.right / a.total - b.right / b.total);
}

export function Results({ outcomes, minutes, onAgain, onClose, onLog }: { outcomes: Outcome[]; minutes: number; onAgain: (questions: Question[]) => void; onClose: () => void; onLog: () => Promise<void> }) {
  const { busy, error, run } = useTask();
  const [isLogged, setIsLogged] = useState(false);
  const missed = outcomes.filter((o) => !o.isRight);
  const [shown, setShown] = useState<"missed" | "all">(missed.length ? "missed" : "all");
  const right = outcomes.length - missed.length;
  const topics = byTopic(outcomes);
  return (
    <Card className="flex flex-col gap-6 p-6">
      <div>
        <p className="text-2xl leading-8 font-semibold">{right} of {outcomes.length} right</p>
        <p className="mt-1 text-[15px] text-muted">{Math.round((right / outcomes.length) * 100)}% in {minutes} min. {missed.length ? "The ones you missed come back tomorrow." : "All of them come back in a few days."}</p>
      </div>
      <div className="flex gap-3">
        <Button kind="primary" onClick={onClose}>Done</Button>
        {missed.length > 0 && <Button onClick={() => onAgain(missed.map((o) => o.source))}>Practice the {missed.length} you missed</Button>}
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
      {topics.length > 1 && (
        <Section title="By topic">
          <ul className="flex flex-col gap-2 text-[15px]">
            {topics.map(([topic, score]) => (
              <li key={topic} className="grid grid-cols-[minmax(0,1fr)_200px_64px] items-center gap-4">
                <span className="truncate"><Rich text={topic} /></span>
                <span aria-hidden="true" className="h-1.5 rounded bg-line"><span className="block h-full rounded bg-accent" style={{ width: `${(score.right / score.total) * 100}%` }} /></span>
                <span className="text-right text-sm text-muted">{score.right} of {score.total}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}
      <Section title="Answers and solutions" aside={<Segmented label="Show" options={[["missed", `Missed (${missed.length})`], ["all", `All (${outcomes.length})`]]} value={shown} onChange={setShown} />}>
        <ol className="flex flex-col divide-y divide-line border-t border-line">
          {outcomes.map(({ question, drawing, response, isRight }, i) =>
            shown === "missed" && isRight ? null : (
              <li key={i} className="flex flex-col gap-3 py-4">
                <p className="text-[15px] leading-6 font-medium whitespace-pre-wrap">{i + 1}. <Rich text={promptOf(question)} env={drawing.env} /></p>
                {question.figure && <div className="max-w-xl"><Figure block={question.figure} env={drawing.env} /></div>}
                <p className="text-[15px] leading-6 whitespace-pre-wrap">
                  <strong className={`font-semibold ${isRight ? "text-good" : "text-danger"}`}>{isRight ? "Right" : "Missed"}</strong>
                  <span className="text-muted"> · Your answer: </span>
                  <Rich text={givenAnswer(question, response) || "none"} />
                </p>
                <Feedback isReview question={question} drawing={drawing} isRight={null} />
              </li>
            ),
          )}
        </ol>
      </Section>
    </Card>
  );
}
