import { type Drawing, rightAnswer } from "../../study/grade";
import type { Question } from "../../study/types";
import { Rich } from "./Rich";

/** What the right answer is and why. */
export function Feedback({ question, drawing, isRight }: { question: Question; drawing: Drawing; isRight: boolean | null }) {
  const showsAnswer = isRight === null ? question.type !== "choice" : !isRight && ["number", "text", "blanks"].includes(question.type);
  return (
    <div role="status" className="flex flex-col gap-2 border-l-2 border-line-strong pl-4 text-[15px] leading-6">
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
      {question.explanation && <p className="whitespace-pre-wrap"><Rich text={question.explanation} env={drawing.env} /></p>}
      {question.solution.length > 0 && (
        <ol className="list-decimal pl-5">
          {question.solution.map((step, i) => <li key={i}><Rich text={step} env={drawing.env} /></li>)}
        </ol>
      )}
    </div>
  );
}
