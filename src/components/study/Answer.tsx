import { useState } from "react";
import { type Drawing, type Response } from "../../study/grade";
import { BLANK } from "../../study/read";
import type { Question, QuestionOf } from "../../study/types";
import { fieldClass } from "../ui";
import { NO_VALUES, Rich } from "./Rich";

type Props<Q> = {
  question: Q;
  drawing: Drawing;
  response: Response;
  onChange: (response: Response) => void;
  /** Whether each part was right, once the answer is checked. */
  marks: boolean[] | null;
};
type Places = (number | null)[];

const optionClass = "flex w-full items-start gap-3 rounded-md border px-3 py-2 text-left text-[15px] leading-6 transition-colors focus-visible:outline-2 focus-visible:outline-accent";
const OPEN = "border-line bg-surface hover:border-accent";
const PICKED = "border-accent bg-accent-soft";
const RIGHT = "border-good bg-good-soft";
const WRONG = "border-danger bg-danger-soft";

const Key = ({ children }: { children: string | number }) => (
  <kbd aria-hidden="true" className="mt-0.5 grid size-5 shrink-0 place-items-center rounded border border-line-strong font-sans text-xs text-muted">{children}</kbd>
);
/** Said in words too, so the color is not the only sign. */
const Verdict = ({ isRight }: { isRight: boolean }) => <span className={`ml-auto shrink-0 text-[13px] font-medium ${isRight ? "text-good" : "text-danger"}`}>{isRight ? "Right" : "Wrong"}</span>;

function Choices({ question, drawing, response, onChange, marks }: Props<QuestionOf<"choice">>) {
  const picked = response as number[];
  const isMulti = question.answers.length > 1;
  const pick = (i: number) => onChange(isMulti ? (picked.includes(i) ? picked.filter((p) => p !== i) : [...picked, i]) : [i]);
  return (
    <div role="group" aria-label="Choices" className="flex flex-col gap-2">
      {isMulti && <p className="text-sm text-muted">Pick every right answer</p>}
      {drawing.order.map((i, place) => {
        const isPicked = picked.includes(i);
        const isAnswer = question.answers.includes(i);
        return (
          <button key={i} type="button" data-key={place + 1} aria-pressed={isPicked} disabled={marks !== null} onClick={() => pick(i)} className={`${optionClass} ${marks ? (isAnswer ? RIGHT : isPicked ? WRONG : "border-line bg-surface text-muted") : isPicked ? PICKED : OPEN}`}>
            <Key>{place + 1}</Key>
            <span><Rich text={question.choices[i]} /></span>
            {marks && (isAnswer || isPicked) && <Verdict isRight={isAnswer} />}
          </button>
        );
      })}
    </div>
  );
}

function Blanks({ question, response, onChange, marks }: Props<QuestionOf<"blanks">>) {
  const typed = response as string[];
  // Splitting on a pattern with one group gives text, blank, text, blank…
  return (
    <p className="text-[17px] leading-10 whitespace-pre-wrap">
      {question.prompt.split(BLANK).map((part, i) => {
        if (i % 2 === 0) return <Rich key={i} text={part} />;
        const index = (i - 1) / 2;
        const longest = Math.max(...part.split("|").map((p) => p.length));
        return (
          <input key={i} aria-label={`Blank ${index + 1}`} autoFocus={index === 0} autoComplete="off" spellCheck={false} disabled={marks !== null} value={typed[index]} onChange={(e) => onChange(typed.map((t, j) => (j === index ? e.target.value : t)))} style={{ width: `${Math.max(7, longest + 3)}ch` }} className={`mx-1 rounded-md border bg-canvas px-2 py-0.5 text-[17px] leading-6 focus-visible:outline-2 focus-visible:outline-accent ${marks ? (marks[index] ? RIGHT : WRONG) : "border-line-strong"}`} />
        );
      })}
    </p>
  );
}

function Order({ question, drawing, response, onChange, marks }: Props<QuestionOf<"order">>) {
  const picked = response as number[];
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm text-muted">Click them in order. Click again to take one back.</p>
      {drawing.order.map((i, place) => {
        const position = picked.indexOf(i);
        return (
          <button key={i} type="button" data-key={place + 1} aria-pressed={position >= 0} disabled={marks !== null} onClick={() => onChange(position >= 0 ? picked.filter((p) => p !== i) : [...picked, i])} className={`${optionClass} ${marks ? (marks[position] ? RIGHT : WRONG) : position >= 0 ? PICKED : OPEN}`}>
            <span className={`grid size-6 shrink-0 place-items-center rounded text-sm font-semibold ${position >= 0 ? "bg-accent text-on-accent" : "border border-dashed border-line-strong"}`}>{position >= 0 ? position + 1 : ""}</span>
            <span><Rich text={question.items[i]} /></span>
            {marks && !marks[position] && <span className="ml-auto shrink-0 text-[13px] text-muted">should be {i + 1}</span>}
          </button>
        );
      })}
    </div>
  );
}

function Match({ question, drawing, response, onChange, marks }: Props<QuestionOf<"match">>) {
  const placed = response as Places;
  const [active, setActive] = useState(0);
  const letters = new Map(drawing.order.map((right, place) => [right, String.fromCharCode(65 + place)]));
  const assign = (right: number) => {
    const next = placed.map((p, i) => (i === active ? right : p === right ? null : p));
    onChange(next);
    const open = next.findIndex((p) => p === null);
    if (open >= 0) setActive(open);
  };
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm text-muted">Pick a term, then what goes with it</p>
      <div className="grid grid-cols-2 items-start gap-4">
        <div role="group" aria-label="Terms" className="flex flex-col gap-2">
          {question.pairs.map(([left], i) => (
            <button key={i} type="button" aria-pressed={active === i} disabled={marks !== null} onClick={() => setActive(i)} className={`${optionClass} ${marks ? (marks[i] ? RIGHT : WRONG) : active === i ? PICKED : OPEN}`}>
              <span><Rich text={left} /></span>
              <span className="ml-auto shrink-0 font-semibold">{letters.get(placed[i] ?? -1) ?? "–"}</span>
              {marks && !marks[i] && <span className="shrink-0 text-[13px] text-muted">should be {letters.get(i)}</span>}
            </button>
          ))}
        </div>
        <div role="group" aria-label="Meanings" className="flex flex-col gap-2">
          {drawing.order.map((right, place) => (
            <button key={right} type="button" data-key={place + 1} disabled={marks !== null} onClick={() => assign(right)} className={`${optionClass} ${OPEN} ${placed.includes(right) ? "text-muted" : ""}`}>
              <span className="shrink-0 font-semibold">{letters.get(right)}</span>
              <span><Rich text={question.pairs[right][1]} /></span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function Sort({ question, drawing, response, onChange, marks }: Props<QuestionOf<"sort">>) {
  const placed = response as Places;
  return (
    <ul className="flex flex-col divide-y divide-line">
      {drawing.order.map((i) => (
        <li key={i} className="flex items-center justify-between gap-4 py-2">
          <span className="text-[15px]"><Rich text={question.items[i].text} /></span>
          <span role="group" aria-label={question.items[i].text} className="flex flex-wrap justify-end gap-1">
            {question.groups.map((group, g) => {
              const isPicked = placed[i] === g;
              const isAnswer = question.items[i].group === g;
              return (
                <button key={g} type="button" aria-pressed={isPicked} disabled={marks !== null} onClick={() => onChange(placed.map((p, j) => (j === i ? g : p)))} className={`rounded-md border px-3 py-1 text-sm focus-visible:outline-2 focus-visible:outline-accent ${marks ? (isAnswer ? RIGHT : isPicked ? WRONG : "border-line text-muted") : isPicked ? PICKED : OPEN}`}>
                  <Rich text={group} />
                </button>
              );
            })}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** The question itself and a way to answer it, whatever its type. */
export function Answer(props: Props<Question>) {
  const { question, drawing, response, onChange, marks } = props;
  const tone = marks ? (marks[0] ? "border-good" : "border-danger") : "";
  return (
    <div className="flex flex-col gap-4">
      {question.type !== "blanks" && (
        <p className="text-[17px] leading-7 font-medium whitespace-pre-wrap">
          <Rich text={question.prompt} env={drawing.env} />
        </p>
      )}
      {question.type === "choice" && <Choices {...props} question={question} />}
      {question.type === "blanks" && <Blanks {...props} question={question} />}
      {question.type === "order" && <Order {...props} question={question} />}
      {question.type === "match" && <Match {...props} question={question} />}
      {question.type === "sort" && <Sort {...props} question={question} />}
      {(question.type === "number" || question.type === "text") && (
        <span className="flex items-center gap-3">
          <input aria-label="Your answer" autoFocus autoComplete="off" spellCheck={false} inputMode={question.type === "number" ? "decimal" : "text"} placeholder="Your answer" disabled={marks !== null} value={response as string} onChange={(e) => onChange(e.target.value)} className={`${fieldClass} max-w-80 ${tone}`} />
          {question.type === "number" && question.unit && <span className="text-[15px] text-muted"><Rich text={question.unit} env={NO_VALUES} /></span>}
        </span>
      )}
      {question.type === "open" && <textarea aria-label="Your answer" rows={4} placeholder="Explain it in your own words" disabled={marks !== null} value={response as string} onChange={(e) => onChange(e.target.value)} className={fieldClass} />}
    </div>
  );
}
