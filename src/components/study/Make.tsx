import { type ReactNode, useEffect, useState } from "react";
import { complete, loadAiConfig } from "../../ai/client";
import { useQuery, useStore } from "../../app/store";
import { useTask } from "../../app/useTask";
import { copyText } from "../../clipboard";
import { type Material, updateStudySet } from "../../db/exams";
import { getSettings } from "../../db/settings";
import { http } from "../../http";
import { parseLoose } from "../../study/looseJson";
import { buildPrompt, copiedPrompt, fixPrompt, type Kind } from "../../study/prompts";
import { isEmpty, mergeSets, readSet } from "../../study/read";
import { EMPTY_SET, type StudySet } from "../../study/types";
import { findTerms, questionsFromCards, readCards, readWritten } from "../../study/write";
import { Button, Card, Checkbox, Dialog, ErrorText, fieldClass } from "../ui";
import { Rich } from "./Rich";

export const TYPE_LABELS = { choice: "Choice", number: "Number", text: "Short answer", blanks: "Fill in", order: "Order", match: "Match", sort: "Sort", open: "Explain" } as const;
const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? "" : "s"}`;

export function CopyButton({ text, children, kind, small, onCopied }: { text: () => string; children: string; kind?: "primary"; small?: boolean; onCopied?: () => void }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  useEffect(() => {
    if (state === "idle") return;
    const timer = setTimeout(() => setState("idle"), 2500);
    return () => clearTimeout(timer);
  }, [state]);
  return (
    <Button
      kind={kind}
      small={small}
      onClick={async () => {
        try {
          await copyText(text());
          setState("copied");
          onCopied?.();
        } catch {
          setState("failed");
        }
      }}
    >
      {state === "copied" ? "Copied" : state === "failed" ? "Could not copy" : children}
    </Button>
  );
}

type Draft = { set: StudySet; problems: string[]; fromAi: boolean };

/** Everything found, to go through before it is added. */
function DraftReview({ draft, onAdd, onClose }: { draft: Draft; onAdd: (set: StudySet) => Promise<void>; onClose: () => void }) {
  const { busy, error, run } = useTask();
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set());
  const { set, problems } = draft;
  const keep = <T extends { id: string }>(items: T[]) => items.filter((item) => !skipped.has(item.id));
  const kept: StudySet = { questions: keep(set.questions), lessons: keep(set.lessons), flashcards: keep(set.flashcards), notes: keep(set.notes), conceptMap: skipped.has("map") ? null : set.conceptMap };
  const rows: { id: string; kind: string; text: string }[] = [
    ...set.lessons.map((l) => ({ id: l.id, kind: "Lesson", text: `${l.title} (${plural(l.sections.length, "part")})` })),
    ...set.questions.map((q) => ({ id: q.id, kind: TYPE_LABELS[q.type], text: q.prompt.replace(/\[\[(.+?)\]\]/g, "[$1]") })),
    ...set.flashcards.map((c) => ({ id: c.id, kind: "Card", text: `${c.front}: ${c.back}` })),
    ...set.notes.map((n) => ({ id: n.id, kind: "Note", text: n.heading || n.points[0] })),
    ...(set.conceptMap ? [{ id: "map", kind: "Concept map", text: set.conceptMap.nodes.map((n) => n.label).join(", ") }] : []),
  ];
  const count = rows.filter((row) => !skipped.has(row.id)).length;
  return (
    <Dialog wide title={`Found ${plural(rows.length, "item")}`} onClose={onClose}>
      {problems.length > 0 && (
        <div className="mb-4 rounded-md border border-line bg-canvas p-3 text-sm">
          <div className="flex items-center justify-between gap-4">
            <p className="font-medium">{plural(problems.length, "part")} left out</p>
            {draft.fromAi && <CopyButton small text={() => fixPrompt(problems)}>Copy a request to fix them</CopyButton>}
          </div>
          <ul className="mt-2 max-h-28 list-disc overflow-y-auto pl-5 text-muted">
            {problems.map((p, i) => <li key={i}>{p}</li>)}
          </ul>
        </div>
      )}
      <ul className="max-h-[45vh] divide-y divide-line overflow-y-auto border-y border-line">
        {rows.map((row) => (
          <li key={row.id} className="flex items-start gap-3 py-2 text-[15px] leading-6">
            <span className="pt-0.5">
              <Checkbox
                label={row.text}
                checked={!skipped.has(row.id)}
                onChange={(on) => {
                  const next = new Set(skipped);
                  if (on) next.delete(row.id);
                  else next.add(row.id);
                  setSkipped(next);
                }}
              />
            </span>
            <span className="w-24 shrink-0 text-sm text-muted">{row.kind}</span>
            <span className="line-clamp-2 min-w-0"><Rich text={row.text} /></span>
          </li>
        ))}
      </ul>
      <div className="mt-4 flex items-center justify-end gap-3">
        <ErrorText>{error}</ErrorText>
        <Button onClick={onClose}>Cancel</Button>
        <Button kind="primary" disabled={busy || count === 0} onClick={() => run(() => onAdd(kept))}>Add {plural(count, "item")}</Button>
      </div>
    </Dialog>
  );
}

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

const Row = ({ title, about, children }: { title: string; about: string; children: ReactNode }) => (
  <div className="grid grid-cols-[180px_minmax(0,1fr)] items-start gap-4 py-3">
    <div className="text-sm">
      <h3 className="font-medium">{title}</h3>
      <p className="text-muted">{about}</p>
    </div>
    <div className="flex flex-wrap items-center gap-2">{children}</div>
  </div>
);

/** Every way to put something into a set, AI or not. All of them end in the same review. */
export function Make({ examId, name, materials, onAdded }: { examId: string; name: string; materials: Material[]; onAdded: (set: StudySet) => void }) {
  const { db, changed } = useStore();
  const { busy, error, run } = useTask();
  const [answer, setAnswer] = useState("");
  const [note, setNote] = useState("");
  const [draft, setDraft] = useState<Draft>();
  const [format, setFormat] = useState<Format>();
  const [making, setMaking] = useState<Kind>();
  const settings = useQuery(getSettings);
  const isConnected = Boolean(settings?.ai_model);

  const readAnswer = (text: string) => {
    const { value, isCut } = parseLoose(text);
    const { set, problems } = readSet(value);
    if (isCut) problems.unshift("The answer was cut off, so the end is missing. Ask the AI to continue with fewer items.");
    if (isEmpty(set)) throw new Error(`Nothing in that answer could be used. ${problems[0] ?? "Check that you copied all of it."}`);
    setDraft({ set, problems, fromAi: true });
  };
  const generate = (kind: Kind) =>
    run(async () => {
      setMaking(kind);
      try {
        readAnswer(await complete(await loadAiConfig(db, http), buildPrompt(kind, name, materials), http));
      } finally {
        setMaking(undefined);
      }
    });
  const fromTerms = () =>
    run(async () => {
      const cards = findTerms(materials.map((m) => m.text).join("\n"));
      if (!cards.length) throw new Error(materials.length ? "No terms were found. This looks for lines such as “Osmosis: movement of water across a membrane”." : "Add some material first, in the Material tab.");
      setDraft({ set: { ...EMPTY_SET, questions: questionsFromCards(cards), flashcards: readSet({ flashcards: cards }).set.flashcards }, problems: [], fromAi: false });
    });
  const add = async (set: StudySet) => {
    await updateStudySet(db, examId, (old) => mergeSets(old, set));
    setDraft(undefined);
    setAnswer("");
    setNote("");
    changed();
    onAdded(set);
  };
  const copied = (kind: Kind) => () => setNote(copiedPrompt(kind, name, materials).hasMaterial ? "Your material is in the prompt. Paste it into any AI app." : "Paste it into any AI app, and attach your slides or notes there.");

  return (
    <Card className="divide-y divide-line px-5 py-2">
      <Row title="With any AI app" about="Copy, ask, paste back">
        <CopyButton small kind="primary" text={() => copiedPrompt("practice", name, materials).text} onCopied={copied("practice")}>Copy practice prompt</CopyButton>
        <CopyButton small kind="primary" text={() => copiedPrompt("lesson", name, materials).text} onCopied={copied("lesson")}>Copy lesson prompt</CopyButton>
        <textarea aria-label="The AI's answer" rows={1} placeholder="Paste its answer" className={`${fieldClass} min-w-40 flex-1 resize-none py-1 text-sm`} value={answer} onChange={(e) => setAnswer(e.target.value)} />
        <Button small disabled={busy || !answer.trim()} onClick={() => run(async () => readAnswer(answer))}>Read answer</Button>
        {note && <p role="status" className="w-full text-sm text-muted">{note}</p>}
      </Row>
      {isConnected && (
        <Row title="With your connected AI" about="Uses the material you added">
          <Button small disabled={busy || !materials.length} onClick={() => generate("practice")}>{making === "practice" ? "Making practice…" : "Make practice"}</Button>
          <Button small disabled={busy || !materials.length} onClick={() => generate("lesson")}>{making === "lesson" ? "Making a lesson…" : "Make a lesson"}</Button>
          <span role="status" className="text-sm text-muted">{making ? "This can take a few minutes" : !materials.length && "Add material first"}</span>
        </Row>
      )}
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
      {draft && <DraftReview draft={draft} onAdd={add} onClose={() => setDraft(undefined)} />}
    </Card>
  );
}
