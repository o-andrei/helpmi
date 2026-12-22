import { useState } from "react";
import type { ConceptMap, Flashcard, Note, Question, StudySet, Walkthrough } from "../ai/studySet";
import { Button, Card, Section, Segmented } from "./ui";

const openOption = "border-line bg-surface hover:border-accent";
const optionClass =
  "w-full rounded-[10px] border px-4 py-3 text-left text-[15px] focus-visible:outline-2 focus-visible:outline-accent";

function Flashcards({ cards }: { cards: Flashcard[] }) {
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const card = cards[index];
  const move = (by: number) => {
    setIndex((index + by + cards.length) % cards.length);
    setFlipped(false);
  };
  return (
    <div className="flex flex-col gap-3">
      <button
        type="button"
        onClick={() => setFlipped(!flipped)}
        className="flex min-h-56 flex-col items-center justify-center gap-4 rounded-[14px] border border-line bg-surface p-8 text-center hover:border-accent focus-visible:outline-2 focus-visible:outline-accent"
      >
        <span className="text-xl leading-7 font-semibold break-words">{card.front}</span>
        {flipped ? <span className="text-[17px] leading-6 break-words">{card.back}</span> : <span className="text-sm text-muted">Click to see the answer</span>}
      </button>
      <div className="flex items-center justify-between">
        <Button onClick={() => move(-1)}>Previous</Button>
        <span className="text-sm text-muted">
          {index + 1} of {cards.length}
        </span>
        <Button onClick={() => move(1)}>Next</Button>
      </div>
    </div>
  );
}

function Notes({ notes }: { notes: Note[] }) {
  return (
    <Card className="flex flex-col gap-6 p-6">
      {notes.map((note, i) => (
        <div key={i}>
          <h3 className="mb-2 text-[17px] font-semibold">{note.heading}</h3>
          <ul className="flex list-disc flex-col gap-1.5 pl-5 text-[15px] leading-[23px]">
            {note.points.map((point, j) => (
              <li key={j}>{point}</li>
            ))}
          </ul>
        </div>
      ))}
    </Card>
  );
}

function Quiz({ questions }: { questions: Question[] }) {
  const [index, setIndex] = useState(0);
  const [chosen, setChosen] = useState<number>();
  const [score, setScore] = useState(0);
  const question = questions[index];

  if (!question) {
    return (
      <Card className="flex flex-col items-center gap-4 p-8">
        <p className="text-xl font-semibold">
          {score} of {questions.length} right
        </p>
        <Button
          onClick={() => {
            setIndex(0);
            setScore(0);
          }}
        >
          Try again
        </Button>
      </Card>
    );
  }
  const answered = chosen !== undefined;
  const mark = (i: number) => {
    if (!answered) return openOption;
    if (i === question.answer) return "border-accent bg-accent-soft font-medium";
    return i === chosen ? "border-danger bg-surface" : "border-line bg-surface opacity-60";
  };
  return (
    <Card className="flex flex-col gap-3 p-6">
      <p className="text-sm text-muted">
        Question {index + 1} of {questions.length}
      </p>
      <p className="mb-2 text-[17px] leading-6 font-semibold whitespace-pre-wrap">{question.question}</p>
      {question.choices.map((choice, i) => (
        <button
          key={i}
          type="button"
          disabled={answered}
          onClick={() => {
            setChosen(i);
            if (i === question.answer) setScore(score + 1);
          }}
          className={`${optionClass} ${mark(i)}`}
        >
          {choice}
        </button>
      ))}
      {answered && (
        <div className="mt-2 flex items-start justify-between gap-6">
          <p role="status" className="text-[15px] leading-[23px]">
            <strong className="font-semibold">{chosen === question.answer ? "Correct." : "Not quite."}</strong> {question.explanation}
          </p>
          <Button
            kind="primary"
            className="shrink-0"
            onClick={() => {
              setIndex(index + 1);
              setChosen(undefined);
            }}
          >
            {index + 1 === questions.length ? "See score" : "Next question"}
          </Button>
        </div>
      )}
    </Card>
  );
}

function ConceptMapView({ map }: { map: ConceptMap }) {
  const [selected, setSelected] = useState(map.nodes[0].id);
  // Evenly around an ellipse, in percent of the box, starting at the top.
  const places = new Map(
    map.nodes.map((node, i) => {
      const angle = (2 * Math.PI * i) / map.nodes.length - Math.PI / 2;
      return [node.id, { x: 50 + 40 * Math.cos(angle), y: 50 + 40 * Math.sin(angle) }];
    }),
  );
  const labelOf = (id: string) => map.nodes.find((n) => n.id === id)?.label;
  const node = map.nodes.find((n) => n.id === selected);
  const touches = (link: ConceptMap["links"][number]) => link.from === selected || link.to === selected;

  return (
    <Card className="grid grid-cols-[minmax(0,1fr)_260px]">
      <div className="relative h-[460px]">
        <svg aria-hidden="true" className="absolute inset-0 size-full">
          {map.links.map((link, i) => {
            const [from, to] = [places.get(link.from), places.get(link.to)];
            if (!from || !to) return null;
            return (
              <line key={i} x1={`${from.x}%`} y1={`${from.y}%`} x2={`${to.x}%`} y2={`${to.y}%`} strokeWidth={touches(link) ? 2 : 1} className={touches(link) ? "stroke-accent" : "stroke-line-strong"} />
            );
          })}
        </svg>
        {map.nodes.map((n) => {
          const place = places.get(n.id);
          return (
            <button
              key={n.id}
              type="button"
              aria-pressed={n.id === selected}
              onClick={() => setSelected(n.id)}
              style={{ left: `${place?.x}%`, top: `${place?.y}%` }}
              className="absolute max-w-36 -translate-x-1/2 -translate-y-1/2 rounded-[10px] border border-line-strong bg-surface px-3 py-2 text-sm leading-[18px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent aria-pressed:border-accent aria-pressed:bg-accent aria-pressed:text-on-accent"
            >
              {n.label}
            </button>
          );
        })}
      </div>
      <div aria-live="polite" className="border-l border-line p-5">
        <h3 className="text-[17px] font-semibold">{node?.label}</h3>
        <p className="mt-2 text-[15px] leading-[23px]">{node?.detail}</p>
        <ul className="mt-4 flex flex-col gap-2 text-sm text-muted">
          {map.links.filter(touches).map((link, i) => (
            <li key={i}>
              {labelOf(link.from)} {link.label || "→"} {labelOf(link.to)}
            </li>
          ))}
        </ul>
      </div>
    </Card>
  );
}

function WalkthroughView({ walkthrough }: { walkthrough: Walkthrough }) {
  const start = walkthrough.steps[0];
  const [stepId, setStepId] = useState<string | null>(start.id);
  const [feedback, setFeedback] = useState("");
  const step = walkthrough.steps.find((s) => s.id === stepId);
  const isOver = !step?.options.length;

  return (
    <Card className="flex flex-col gap-3 p-6">
      <h3 className="text-[17px] font-semibold">{walkthrough.title}</h3>
      {feedback && (
        <p role="status" className="rounded-[10px] bg-accent-soft px-4 py-3 text-[15px] leading-[23px]">
          {feedback}
        </p>
      )}
      {step && <p className="mb-1 text-[15px] leading-[23px] whitespace-pre-wrap">{step.text}</p>}
      {step?.options.map((option, i) => (
        <button
          key={i}
          type="button"
          onClick={() => {
            setFeedback(option.feedback);
            setStepId(option.next);
          }}
          className={`${optionClass} ${openOption}`}
        >
          {option.label}
        </button>
      ))}
      {isOver && (
        <div className="flex items-center justify-between">
          <p className="text-[15px] font-medium">You finished this walkthrough.</p>
          <Button
            onClick={() => {
              setStepId(start.id);
              setFeedback("");
            }}
          >
            Start again
          </Button>
        </div>
      )}
    </Card>
  );
}

const TOOLS = [
  ["flashcards", "Flashcards"],
  ["notes", "Notes"],
  ["questions", "Practice"],
  ["conceptMap", "Concept map"],
  ["walkthrough", "Walkthrough"],
] as const;
type Tool = (typeof TOOLS)[number][0];

/** Fixed templates filled from the study set. The AI supplies text only, never markup or code. */
export function StudyTools({ set }: { set: StudySet }) {
  const available = TOOLS.filter(([tool]) => (Array.isArray(set[tool]) ? set[tool].length > 0 : set[tool] !== null));
  const [tool, setTool] = useState<Tool>(available[0][0]);
  return (
    <Section title="Study tools">
      <div className="mb-3">
        <Segmented label="Study tool" options={available} value={tool} onChange={setTool} />
      </div>
      {tool === "flashcards" && <Flashcards cards={set.flashcards} />}
      {tool === "notes" && <Notes notes={set.notes} />}
      {tool === "questions" && <Quiz questions={set.questions} />}
      {tool === "conceptMap" && set.conceptMap && <ConceptMapView map={set.conceptMap} />}
      {tool === "walkthrough" && set.walkthrough && <WalkthroughView walkthrough={set.walkthrough} />}
    </Section>
  );
}
