import { useState } from "react";
import { useTask } from "../../app/useTask";
import type { Material } from "../../db/exams";
import { type Kind, moreIdeas, withoutRepeats } from "../../study/prompts";
import { readSet } from "../../study/read";
import { EMPTY_SET, type StudySet } from "../../study/types";
import { findTerms, questionsFromCards, readCards, readWritten } from "../../study/write";
import { Button, Card, Dialog, ErrorText, fieldClass } from "../ui";
import { AskAi, type Draft, type OnAdded, Row, useDraft } from "./AskAi";

const FORMATS = {
  questions: {
    title: "Write questions",
    help: (
      <>
        One question after another, with an empty line between them. Start the lines under it with:
        <span className="mt-2 grid grid-cols-2 gap-x-6 gap-y-1 text-ink">
          <span><code>*</code> right choice, <code>-</code> wrong choice</span>
          <span><code>=</code> answer (<code>|</code> between spellings)</span>
          <span><code>&gt;</code> next item in order</span>
          <span><code>term :: meaning</code> to match</span>
          <span><code>item =&gt; group</code> to sort</span>
          <span><code>~</code> model answer to compare with</span>
          <span><code>[[word]]</code> in the question is a blank</span>
          <span><code>?</code> hint, <code>!</code> explanation, <code>#</code> topic</span>
        </span>
        <span className="mt-2 block">
          New numbers every time: write <code>{"{{m}}"}</code> in the question, then <code>@ m = 2 to 12</code> and <code>= m * 9.8 [N]</code>
        </span>
      </>
    ),
    placeholder: "# Cells\nWhich part makes most of the ATP?\n* Mitochondria\n- Nucleus\n- Cell wall\n! It runs cellular respiration\n\nThe [[nucleus]] stores DNA",
    read: readWritten,
  },
  exam: {
    title: "Paste a practice exam",
    help: "Numbered questions with choices A, B, C. Answers can follow each question (Answer: B) or come in an answer key at the end. Mark the rest with a * in front of the right choice.",
    placeholder: "1. Which part makes most of the ATP?\nA. Nucleus\nB. Mitochondria\nAnswer: B",
    read: readWritten,
  },
  cards: {
    title: "Add cards",
    help: "One card per line: the term, then its meaning after a tab, a dash or a colon. Lists copied from a spreadsheet and Anki’s plain text export work too.",
    placeholder: "Osmosis: movement of water across a membrane\nDiffusion: spreading from high to low concentration",
    read: readCards,
  },
} as const;
type Format = keyof typeof FORMATS;

function WriteDialog({ format, onRead, onClose }: { format: Format; onRead: (draft: Omit<Draft, "fromAi">) => void; onClose: () => void }) {
  const [text, setText] = useState("");
  const { title, help, placeholder, read } = FORMATS[format];
  const { set, problems } = read(text);
  const count = set.questions.length + set.flashcards.length;
  return (
    <Dialog wide title={title} onClose={onClose}>
      <div className="mb-3 text-sm text-muted [&_code]:rounded [&_code]:bg-canvas [&_code]:px-1 [&_code]:text-ink">{help}</div>
      <textarea aria-label={title} autoFocus rows={14} spellCheck placeholder={placeholder} className={`${fieldClass} font-mono text-sm`} value={text} onChange={(e) => setText(e.target.value)} />
      <div className="mt-4 flex items-center justify-end gap-3">
        <p role="status" className="mr-auto text-sm text-muted">{text.trim() && `${count} ready${problems.length ? `, ${problems.length} not finished: ${problems[0]}` : ""}`}</p>
        <Button onClick={onClose}>Cancel</Button>
        <Button kind="primary" disabled={!count} onClick={() => onRead({ set, problems })}>Continue</Button>
      </div>
    </Dialog>
  );
}

const KINDS: Kind[] = ["practice", "lesson", "map"];

/** Every way to put something into a set, AI or not. All of them end in the same review. */
export function Make({ examId, name, materials, set, onAdded }: { examId: string; name: string; materials: Material[]; set: StudySet; onAdded: OnAdded }) {
  const { busy, error, run } = useTask();
  const [format, setFormat] = useState<Format>();
  const { setDraft, review } = useDraft(examId, onAdded);
  const fromTerms = () =>
    run(async () => {
      const cards = findTerms(materials.map((m) => m.text).join("\n"));
      if (!cards.length) throw new Error(materials.length ? "No terms were found. This looks for lines such as “Osmosis: movement of water across a membrane”." : "Add some material first, in the Material tab.");
      setDraft({ set: { ...EMPTY_SET, questions: questionsFromCards(cards), flashcards: readSet({ flashcards: cards }).set.flashcards }, problems: [], fromAi: false });
    });

  return (
    <Card className="divide-y divide-line px-5 py-2">
      <AskAi examId={examId} name={name} materials={materials} kinds={KINDS} more={(kind) => (kind === "practice" ? withoutRepeats(set.questions) : kind === "map" ? moreIdeas(set.conceptMap) : "")} onAdded={onAdded} />
      <Row title="Without AI" about="Works offline">
        <Button small onClick={() => setFormat("questions")}>Write questions</Button>
        <Button small onClick={() => setFormat("exam")}>Paste a practice exam</Button>
        <Button small disabled={busy} onClick={fromTerms}>Find terms in my material</Button>
        <Button small onClick={() => setFormat("cards")}>Add cards</Button>
      </Row>
      {error && <div className="py-3"><ErrorText>{error}</ErrorText></div>}
      {format && (
        <WriteDialog
          format={format}
          onClose={() => setFormat(undefined)}
          onRead={(read) => {
            setFormat(undefined);
            setDraft({ ...read, fromAi: false });
          }}
        />
      )}
      {review}
    </Card>
  );
}
