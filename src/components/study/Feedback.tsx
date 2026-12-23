import { type Drawing, rightAnswer } from "../../study/grade";
import type { Question } from "../../study/types";
import { Rich } from "./Rich";

export function Hints({ question, drawing, count }: { question: Question; drawing: Drawing; count: number }) {
  if (!count) return null;
  return (
    <ul className="flex flex-col gap-1 text-[15px] leading-6 text-muted">
      {question.hints.slice(0, count).map((hint, i) => <li key={i}>Hint: <Rich text={hint} env={drawing.env} /></li>)}
    </ul>
  );
}

/** What the right answer is, why, and how to get there. `isReview` is for when the question itself does not show the answer. */
export function Feedback({ question, drawing, isRight, isReview }: { question: Question; drawing: Drawing; isRight: boolean | null; isReview?: boolean }) {
  const showsAnswer = isReview || (isRight === null ? question.type !== "choice" : !isRight && ["number", "text", "blanks"].includes(question.type));
  return (
    <div role={isReview ? undefined : "status"} className="flex flex-col gap-2 border-l-2 border-line-strong pl-4 text-[15px] leading-6">
      {isRight !== null && <p className={`font-semibold ${isRight ? "text-good" : "text-danger"}`}>{isRight ? "Right" : "Not quite"}</p>}
      {showsAnswer && (
        <p className="whitespace-pre-wrap">
          <span className="text-muted">{question.type === "open" ? "A good answer: " : "Answer: "}</span>
          <Rich text={rightAnswer(question, drawing.env)} />
        </p>
      )}
      {question.type === "open" && question.points.length > 0 && (
        <ul className="list-disc pl-5">
          {question.points.map((point, i) => <li key={i}><Rich text={point} /></li>)}
        </ul>
      )}
      {question.explanation && <p className="max-w-[68ch] whitespace-pre-wrap"><Rich text={question.explanation} env={drawing.env} /></p>}
      {question.solution.length > 0 && (
        <div>
          <p className="text-sm font-medium text-muted">Solution</p>
          <ol className="max-w-[68ch] list-decimal pl-5">
            {question.solution.map((step, i) => <li key={i}><Rich text={step} env={drawing.env} /></li>)}
          </ol>
        </div>
      )}
    </div>
  );
}
