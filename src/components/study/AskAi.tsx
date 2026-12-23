import { type ReactNode, useEffect, useState } from "react";
import { complete, loadAiConfig, type Prompt } from "../../ai/client";
import { useQuery, useStore } from "../../app/store";
import { useTask } from "../../app/useTask";
import { copyText } from "../../clipboard";
import { type Material, updateStudySet } from "../../db/exams";
import { getSettings } from "../../db/settings";
import { http } from "../../http";
import { parseLoose } from "../../study/looseJson";
import { buildPrompt, copiedPrompt, fixPrompt, type Kind } from "../../study/prompts";
import { isEmpty, mergeSets, readSet } from "../../study/read";
import type { StudySet } from "../../study/types";
import { Button, Checkbox, Dialog, ErrorText, fieldClass } from "../ui";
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

export type Draft = { set: StudySet; problems: string[]; fromAi: boolean };

/** Everything found, to go through before it is added. */
function DraftReview({ draft, onAdd, onClose }: { draft: Draft; onAdd: (set: StudySet) => Promise<void>; onClose: () => void }) {
  const { busy, error, run } = useTask();
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set());
  const { set, problems } = draft;
  const keep = <T extends { id: string }>(items: T[]) => items.filter((item) => !skipped.has(item.id));
  const kept: StudySet = { questions: keep(set.questions), lessons: keep(set.lessons), flashcards: keep(set.flashcards), notes: keep(set.notes), conceptMap: skipped.has("map") ? null : set.conceptMap };
  const rows: { id: string; kind: string; text: string }[] = [
    ...set.lessons.map((l) => ({ id: l.id, kind: "Lesson", text: `${l.title} (${plural(l.sections.length, l.continues ? "more part" : "part")})` })),
    ...set.questions.map((q) => ({ id: q.id, kind: TYPE_LABELS[q.type], text: q.prompt.replace(/\[\[(.+?)\]\]/g, "[$1]") })),
    ...set.flashcards.map((c) => ({ id: c.id, kind: "Card", text: `${c.front}: ${c.back}` })),
    ...set.notes.map((n) => ({ id: n.id, kind: "Note", text: n.heading || n.points[0] })),
    ...(set.conceptMap ? [{ id: "map", kind: "Concept map", text: set.conceptMap.nodes.map((n) => n.label).join(", ") }] : []),
  ];
  const count = rows.filter((row) => !skipped.has(row.id)).length;
  const groups = [
    { name: "Questions", ids: set.questions.map((q) => q.id) },
    { name: "Lessons", ids: set.lessons.map((l) => l.id) },
    { name: "Cards", ids: set.flashcards.map((c) => c.id) },
    { name: "Notes", ids: set.notes.map((n) => n.id) },
    { name: "Map", ids: set.conceptMap ? ["map"] : [] },
  ].filter((group) => group.ids.length);
  const setAll = (ids: string[], on: boolean) => setSkipped(new Set(on ? [...skipped].filter((id) => !ids.includes(id)) : [...skipped, ...ids]));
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
      {groups.length > 1 && (
        <div role="group" aria-label="What to add" className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-[15px]">
          {groups.map(({ name, ids }) => {
            const on = ids.filter((id) => !skipped.has(id)).length;
            return (
              <label key={name} className="flex cursor-pointer items-center gap-2 font-medium">
                <Checkbox label={`Add ${name.toLowerCase()}`} checked={on > 0} onChange={(add) => setAll(ids, add)} />
                {name}
                <span className="text-sm font-normal text-muted">{on < ids.length ? `${on} of ${ids.length}` : ids.length}</span>
              </label>
            );
          })}
        </div>
      )}
      <ul className="max-h-[45vh] divide-y divide-line overflow-y-auto border-y border-line">
        {rows.map((row) => (
          <li key={row.id} className="flex items-start gap-3 py-2 text-[15px] leading-6">
            <span className="pt-0.5">
              <Checkbox
                label={row.text}
                checked={!skipped.has(row.id)}
                onChange={(on) => setAll([row.id], on)}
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

export const Row = ({ title, about, children }: { title: string; about: string; children: ReactNode }) => (
  <div className="grid grid-cols-[180px_minmax(0,1fr)] items-start gap-4 py-3">
    <div className="text-sm">
      <h3 className="font-medium">{title}</h3>
      <p className="text-muted">{about}</p>
    </div>
    <div className="flex flex-wrap items-center gap-2">{children}</div>
  </div>
);

export type OnAdded = (added: StudySet, set: StudySet) => void;
/** Holds what was found until it has been looked through, then adds it. */
export function useDraft(examId: string, onAdded: OnAdded) {
  const { db, changed } = useStore();
  const [draft, setDraft] = useState<Draft>();
  const add = async (added: StudySet) => {
    let set = added;
    await updateStudySet(db, examId, (old) => (set = mergeSets(old, added)));
    setDraft(undefined);
    changed();
    onAdded(added, set);
  };
  return { setDraft, review: draft && <DraftReview draft={draft} onAdd={add} onClose={() => setDraft(undefined)} /> };
}

const LABELS: Record<Kind, { copy: string; make: string; busy: string }> = {
  practice: { copy: "Copy practice prompt", make: "Make practice", busy: "Making practice…" },
  lesson: { copy: "Copy lesson prompt", make: "Make a lesson", busy: "Making a lesson…" },
  map: { copy: "Copy map prompt", make: "Make a map", busy: "Making a map…" },
};
type Props = { examId: string; name: string; materials: Material[]; kinds: readonly Kind[]; more?: (kind: Kind) => string; onAdded: OnAdded };

/** Asks an AI: copy a prompt and paste the answer, or let the connected one do both. The paste box takes any kind of answer. */
export function AskAi({ examId, name, materials, kinds, more = () => "", onAdded }: Props) {
  const { db } = useStore();
  const { busy, error, run } = useTask();
  const [answer, setAnswer] = useState("");
  const [note, setNote] = useState("");
  const [making, setMaking] = useState<Kind>();
  const isConnected = Boolean(useQuery(getSettings)?.ai_model);
  const { setDraft, review } = useDraft(examId, (added, set) => {
    setAnswer("");
    setNote("");
    onAdded(added, set);
  });

  const readAnswer = (text: string) => {
    const { value, isCut } = parseLoose(text);
    const { set, problems } = readSet(value);
    if (isCut) problems.unshift(set.lessons.length ? "The answer was cut off. Add what arrived, then use “Add parts” in the lesson for the rest." : "The answer was cut off, so the end is missing. Add what arrived, then ask for more.");
    if (isEmpty(set)) throw new Error(`Nothing in that answer could be used. ${problems[0] ?? "Check that you copied all of it."}`);
    setDraft({ set, problems, fromAi: true });
  };
  const generate = (kind: Kind) =>
    run(async () => {
      setMaking(kind);
      try {
        const prompt: Prompt = buildPrompt(kind, name, materials, more(kind));
        readAnswer(await complete(await loadAiConfig(db, http), prompt, http, { mayBeCut: true }));
      } finally {
        setMaking(undefined);
      }
    });
  const prompt = (kind: Kind) => copiedPrompt(kind, name, materials, more(kind));

  return (
    <>
      <Row title="With any AI app" about="Copy, ask, paste back">
        {kinds.map((kind) => (
          <CopyButton key={kind} small kind="primary" text={() => prompt(kind).text} onCopied={() => setNote(prompt(kind).hasMaterial ? "Your material is in the prompt. Paste it into any AI app." : "Paste it into any AI app, and attach your slides or notes there.")}>
            {LABELS[kind].copy}
          </CopyButton>
        ))}
        <textarea aria-label="The AI's answer" rows={1} placeholder="Paste its answer" className={`${fieldClass} min-w-40 flex-1 resize-none py-1 text-sm`} value={answer} onChange={(e) => setAnswer(e.target.value)} />
        <Button small disabled={busy || !answer.trim()} onClick={() => run(async () => readAnswer(answer))}>Read answer</Button>
        {note && <p role="status" className="w-full text-sm text-muted">{note}</p>}
      </Row>
      {isConnected && (
        <Row title="With your connected AI" about="Uses the material you added">
          {kinds.map((kind) => <Button key={kind} small disabled={busy || !materials.length} onClick={() => generate(kind)}>{making === kind ? LABELS[kind].busy : LABELS[kind].make}</Button>)}
          <span role="status" className="text-sm text-muted">{making ? "This can take a few minutes" : !materials.length && "Add material first"}</span>
        </Row>
      )}
      {error && <div className="py-3"><ErrorText>{error}</ErrorText></div>}
      {review}
    </>
  );
}
