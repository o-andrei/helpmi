import { type ReactNode, useEffect, useRef, useState } from "react";
import { calc, type Env, isTrue } from "../../study/expr";
import { draw, emptyResponse, grade, isAnswered } from "../../study/grade";
import type { Block, BlockOf, Question, Variable } from "../../study/types";
import { Button, Checkbox, Segmented } from "../ui";
import { Answer } from "./Answer";
import { Diagram } from "./Diagram";
import { Feedback, Hints } from "./Feedback";
import { Bars, Plot } from "./Plot";
import { Rich } from "./Rich";

export interface Live {
  env: Env;
  variables: Variable[];
  set: (values: Record<string, number>) => void;
}

const Title = ({ children }: { children: string }) => (children ? <h4 className="text-[15px] font-semibold"><Rich text={children} /></h4> : null);

/** Seconds to go from one end of a slider to the other. */
const PLAY_SECONDS = 8;

function Slider({ variable, value, set }: { variable: Variable; value: number; set: Live["set"] }) {
  const [isPlaying, setIsPlaying] = useState(false);
  const latest = useRef({ value, set });
  latest.current = { value, set };
  const { id, min, max, step } = variable;
  useEffect(() => {
    if (!isPlaying) return;
    let frame = 0;
    let last = performance.now();
    let exact = latest.current.value >= max ? min : latest.current.value;
    const tick = (now: number) => {
      exact = Math.min(max, exact + ((max - min) * (now - last)) / 1000 / PLAY_SECONDS);
      last = now;
      const next = exact >= max ? max : Number((min + Math.floor((exact - min) / step + 1e-9) * step).toPrecision(12));
      if (next !== latest.current.value) latest.current.set({ [id]: next });
      if (exact >= max) setIsPlaying(false);
      else frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [isPlaying, id, min, max, step]);

  return (
    <div className="flex flex-col gap-1">
      <span className="flex items-baseline justify-between gap-3 text-sm">
        <span className="text-muted"><Rich text={variable.label} /></span>
        <span className="font-semibold">{value.toLocaleString("en-US", { maximumFractionDigits: 4 })} <Rich text={variable.unit} /></span>
      </span>
      <span className="flex items-center gap-3">
        <input
          type="range"
          aria-label={variable.label}
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => {
            setIsPlaying(false);
            set({ [id]: Number(e.target.value) });
          }}
          className="h-6 w-full cursor-pointer accent-accent focus-visible:outline-2 focus-visible:outline-accent"
        />
        {variable.canPlay && (
          <Button small className="shrink-0" aria-label={`${isPlaying ? "Pause" : "Play"} ${variable.label}`} onClick={() => setIsPlaying(!isPlaying)}>
            {isPlaying ? "Pause" : "Play"}
          </Button>
        )}
      </span>
    </div>
  );
}

function Controls({ block, live }: { block: BlockOf<"controls">; live: Live }) {
  return (
    <div className="flex flex-col gap-4 rounded-md border border-line bg-canvas p-4">
      {block.variables.map((id) => {
        const variable = live.variables.find((v) => v.id === id);
        if (!variable) return null;
        const value = Number(live.env.scope.get(id));
        if (variable.kind === "slider") return <Slider key={id} variable={variable} value={value} set={live.set} />;
        if (variable.kind === "toggle") {
          return (
            <label key={id} className="flex cursor-pointer items-center gap-3 text-sm">
              <Checkbox label={variable.label} checked={value === 1} onChange={(on) => live.set({ [id]: Number(on) })} />
              <Rich text={variable.label} />
            </label>
          );
        }
        return (
          <span key={id} className="flex flex-col items-start gap-1.5 text-sm">
            <span className="text-muted"><Rich text={variable.label} /></span>
            <Segmented label={variable.label} options={variable.options.map((o) => [String(o.value), o.label] as const)} value={String(value)} onChange={(v) => live.set({ [id]: Number(v) })} />
          </span>
        );
      })}
    </div>
  );
}

function Steps({ block, live }: { block: BlockOf<"steps">; live: Live }) {
  const [index, setIndex] = useState(0);
  const step = block.steps[index];
  // The first step describes a state too, so opening the part puts it there.
  useEffect(() => live.set(block.steps[0].set), [block]);
  const go = (to: number) => {
    setIndex(to);
    live.set(block.steps[to].set);
  };
  return (
    <div className="flex flex-col gap-3 rounded-md border border-line p-4">
      <Title>{block.title}</Title>
      <ol className="flex gap-1">
        {block.steps.map((s, i) => (
          <li key={i} className="flex-1">
            <button type="button" aria-label={`Step ${i + 1}: ${s.title}`} aria-current={i === index ? "step" : undefined} onClick={() => go(i)} className={`block h-6 w-full border-t-4 focus-visible:outline-2 focus-visible:outline-accent ${i <= index ? "border-accent" : "border-line"}`} />
          </li>
        ))}
      </ol>
      <div aria-live="polite" className="min-h-16 text-[15px] leading-6">
        <p className="font-semibold"><Rich text={step.title || `Step ${index + 1}`} /></p>
        <p className="whitespace-pre-wrap"><Rich text={step.text} env={live.env} /></p>
      </div>
      <div className="flex items-center justify-between">
        <Button disabled={index === 0} onClick={() => go(index - 1)}>Back</Button>
        <span className="text-sm text-muted">{index + 1} of {block.steps.length}</span>
        <Button disabled={index === block.steps.length - 1} onClick={() => go(index + 1)}>Next step</Button>
      </div>
    </div>
  );
}

function Challenge({ block, live }: { block: BlockOf<"challenge">; live: Live }) {
  const isMet = isTrue(calc(live.env, block.goal));
  // Meeting it by luck before touching anything does not count.
  const [startsMet] = useState(isMet);
  const [wasMissed, setWasMissed] = useState(!startsMet);
  const [showsHint, setShowsHint] = useState(false);
  useEffect(() => {
    if (!isMet) setWasMissed(true);
  }, [isMet]);
  const isSolved = isMet && wasMissed;
  return (
    <div className={`flex flex-col gap-2 rounded-md border p-4 ${isSolved ? "border-good bg-good-soft" : "border-line-strong"}`}>
      <p className="text-[13px] font-medium text-muted">Challenge</p>
      <p className="text-[17px] leading-7 font-medium"><Rich text={block.prompt} env={live.env} /></p>
      <div role="status" className="text-[15px] leading-6">
        {isSolved ? <p><strong className="font-semibold text-good">Solved.</strong> <Rich text={block.success} env={live.env} /></p> : <p className="text-muted">Change the controls until it works</p>}
      </div>
      {!isSolved && block.hint && (showsHint ? <p className="text-sm text-muted"><Rich text={block.hint} /></p> : <Button small className="self-start" onClick={() => setShowsHint(true)}>Hint</Button>)}
    </div>
  );
}

function Reveal({ block, live }: { block: BlockOf<"reveal">; live: Live }) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <div className="flex flex-col items-start gap-3 rounded-md border border-line p-4">
      <p className="text-[15px] leading-6 font-medium"><Rich text={block.prompt} /></p>
      {isOpen ? <p className="text-[15px] leading-6 whitespace-pre-wrap"><Rich text={block.answer} env={live.env} /></p> : <Button onClick={() => setIsOpen(true)}>Show answer</Button>}
    </div>
  );
}

function Scenario({ block }: { block: BlockOf<"scenario"> }) {
  const [stepId, setStepId] = useState<string | null>(block.steps[0].id);
  const [feedback, setFeedback] = useState("");
  const step = block.steps.find((s) => s.id === stepId);
  return (
    <div className="flex flex-col gap-3 rounded-md border border-line p-4">
      <Title>{block.title}</Title>
      {feedback && <p role="status" className="border-l-2 border-accent pl-4 text-[15px] leading-6"><Rich text={feedback} /></p>}
      {step && <p className="text-[15px] leading-6 whitespace-pre-wrap"><Rich text={step.text} /></p>}
      {step?.options.map((option, i) => (
        <button
          key={i}
          type="button"
          onClick={() => {
            setFeedback(option.feedback);
            setStepId(option.next);
          }}
          className="rounded-md border border-line px-3 py-2 text-left text-[15px] leading-6 hover:border-accent focus-visible:outline-2 focus-visible:outline-accent"
        >
          <Rich text={option.label} />
        </button>
      ))}
      {!step?.options.length && (
        <div className="flex items-center justify-between">
          <p className="text-[15px] font-medium">Finished</p>
          <Button
            onClick={() => {
              setStepId(block.steps[0].id);
              setFeedback("");
            }}
          >
            Start again
          </Button>
        </div>
      )}
    </div>
  );
}

/** A worked problem. Each step waits, so there is time to think of it first. */
function Example({ block, live }: { block: BlockOf<"example">; live: Live }) {
  const [shown, setShown] = useState(0);
  const isDone = shown >= block.steps.length;
  return (
    <div className="flex flex-col gap-3 rounded-md border border-line bg-canvas p-4">
      <p className="text-[13px] font-medium text-muted">Example problem</p>
      <Title>{block.title}</Title>
      <p className="max-w-[68ch] text-[15px] leading-7 whitespace-pre-wrap"><Rich text={block.problem} env={live.env} /></p>
      {block.figure && <Figure block={block.figure} env={live.env} />}
      {shown > 0 && (
        <ol aria-live="polite" className="flex flex-col gap-3 border-t border-line pt-3">
          {block.steps.slice(0, shown).map((step, i) => (
            <li key={i} className="grid grid-cols-[24px_minmax(0,1fr)] gap-2 text-[15px] leading-6">
              <span className="font-semibold text-muted">{i + 1}</span>
              <span className="max-w-[68ch]">
                {step.title && <strong className="block font-semibold"><Rich text={step.title} env={live.env} /></strong>}
                <span className="whitespace-pre-wrap"><Rich text={step.text} env={live.env} /></span>
              </span>
            </li>
          ))}
        </ol>
      )}
      {isDone && block.answer && <p className="border-l-2 border-good pl-4 text-[15px] leading-6"><span className="text-muted">Answer: </span><strong className="font-semibold"><Rich text={block.answer} env={live.env} /></strong></p>}
      <div className="flex gap-2">
        {isDone ? (
          <Button small onClick={() => setShown(0)}>Hide the steps</Button>
        ) : (
          <>
            <Button small onClick={() => setShown(shown + 1)}>{shown ? "Next step" : "Show the first step"}</Button>
            <Button small onClick={() => setShown(block.steps.length)}>Show all</Button>
          </>
        )}
      </div>
    </div>
  );
}

/** One question inside a lesson. Trying again draws new numbers. */
function Check({ question }: { question: Question }) {
  const [drawing, setDrawing] = useState(() => draw(question));
  const [response, setResponse] = useState(() => emptyResponse(question));
  const [isChecked, setIsChecked] = useState(false);
  const [hints, setHints] = useState(0);
  const result = isChecked ? grade(question, drawing.env, response) : null;
  return (
    <div className="flex flex-col gap-4 rounded-md border border-line p-4">
      <Answer key={isChecked ? "checked" : "open"} question={question} drawing={drawing} response={response} onChange={setResponse} marks={isChecked ? (result?.parts ?? []) : null} />
      {!isChecked && <Hints question={question} drawing={drawing} count={hints} />}
      {isChecked && <Feedback question={question} drawing={drawing} isRight={isAnswered(question, response) ? (result?.isRight ?? null) : null} />}
      {isChecked ? (
        <Button
          className="self-start"
          onClick={() => {
            setDrawing(draw(question));
            setResponse(emptyResponse(question));
            setIsChecked(false);
            setHints(0);
          }}
        >
          Try again
        </Button>
      ) : (
        <div className="flex gap-2">
          <Button disabled={!isAnswered(question, response)} onClick={() => setIsChecked(true)}>Check</Button>
          {hints < question.hints.length && <Button onClick={() => setHints(hints + 1)}>{hints ? "Another hint" : "Hint"}</Button>}
          <Button onClick={() => setIsChecked(true)}>Show solution</Button>
        </div>
      )}
    </div>
  );
}

const CALLOUTS = { key: ["border-accent", "Key idea"], warning: ["border-danger", "Watch out"], example: ["border-line-strong", "Example"] } as const;

function render(block: Block, live: Live): ReactNode {
  const { env } = live;
  switch (block.type) {
    case "text":
      return <p className="max-w-[68ch] text-[15px] leading-7 whitespace-pre-wrap"><Rich text={block.text} env={env} /></p>;
    case "callout":
      return (
        <div className={`border-l-2 pl-4 ${CALLOUTS[block.tone][0]}`}>
          <p className="text-[15px] font-semibold"><Rich text={block.title || CALLOUTS[block.tone][1]} /></p>
          <p className="max-w-[68ch] text-[15px] leading-7 whitespace-pre-wrap"><Rich text={block.text} env={env} /></p>
        </div>
      );
    case "controls":
      return <Controls block={block} live={live} />;
    case "readout":
      return (
        <dl className="flex flex-wrap gap-x-8 gap-y-3">
          {block.items.map((item, i) => (
            <div key={i}>
              <dt className="text-[13px] text-muted"><Rich text={item.label} /></dt>
              <dd className="text-xl leading-7 font-semibold"><Rich text={item.value} env={env} /></dd>
            </div>
          ))}
        </dl>
      );
    case "plot":
      return <Plot block={block} env={env} />;
    case "bars":
      return <Bars block={block} env={env} />;
    case "diagram":
      return <Diagram block={block} env={env} />;
    case "steps":
      return <Steps block={block} live={live} />;
    case "challenge":
      return <Challenge block={block} live={live} />;
    case "example":
      return <Example block={block} live={live} />;
    case "reveal":
      return <Reveal block={block} live={live} />;
    case "table":
      return (
        <figure className="flex flex-col gap-2 overflow-x-auto">
          <Title>{block.title}</Title>
          <table className="w-full text-left text-[15px] leading-6">
            <thead>
              <tr className="border-b border-line-strong">{block.columns.map((c, i) => <th key={i} scope="col" className="py-2 pr-4 text-sm font-medium text-muted"><Rich text={c} /></th>)}</tr>
            </thead>
            <tbody>
              {block.rows.map((row, i) => (
                <tr key={i} className="border-b border-line align-top">{row.map((cell, j) => <td key={j} className="py-2 pr-4"><Rich text={cell} env={env} /></td>)}</tr>
              ))}
            </tbody>
          </table>
        </figure>
      );
    case "timeline":
      return (
        <figure className="flex flex-col gap-3">
          <Title>{block.title}</Title>
          <ol className="border-l-2 border-line">
            {block.events.map((event, i) => (
              <li key={i} className="relative pb-4 pl-5 last:pb-0">
                <span aria-hidden="true" className="absolute top-1.5 -left-[5px] size-2 rounded-full bg-accent" />
                <p className="text-[13px] font-medium text-muted"><Rich text={event.when} /></p>
                <p className="text-[15px] font-semibold"><Rich text={event.title} /></p>
                <p className="max-w-[68ch] text-[15px] leading-6"><Rich text={event.text} /></p>
              </li>
            ))}
          </ol>
        </figure>
      );
    case "scenario":
      return <Scenario block={block} />;
    case "question":
      return <Check question={block.question} />;
    case "columns":
      return (
        <div className="grid items-start gap-6" style={{ gridTemplateColumns: `repeat(${block.columns.length}, minmax(0, 1fr))` }}>
          {block.columns.map((column, i) => <div key={i} className="flex flex-col gap-4"><Blocks blocks={column} live={live} /></div>)}
        </div>
      );
  }
}

export function Blocks({ blocks, live }: { blocks: Block[]; live: Live }) {
  return blocks.map((block, i) => (block.show === null || isTrue(calc(live.env, block.show)) ? <div key={i}>{render(block, live)}</div> : null));
}
export const Figure = ({ block, env }: { block: Block; env: Env }) => <Blocks blocks={[block]} live={{ env, variables: [], set: () => {} }} />;
