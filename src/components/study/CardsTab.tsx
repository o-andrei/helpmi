import { type FormEvent, useState } from "react";
import { useStore } from "../../app/store";
import { useTask } from "../../app/useTask";
import { recordReview } from "../../db/reviews";
import { type Grade, planFor, type Review } from "../../study/schedule";
import type { Flashcard, Note } from "../../study/types";
import { Button, Card, Dialog, Empty, ErrorText, Field, fieldClass } from "../ui";
import { Rich } from "./Rich";

const GRADES: [Grade, string][] = [["again", "Again"], ["hard", "Hard"], ["good", "Good"], ["easy", "Easy"]];
export const RowButton = ({ label, danger, onClick, children }: { label: string; danger?: boolean; onClick: () => void; children: string }) => (
  <button type="button" aria-label={label} onClick={onClick} className={`rounded px-2 py-1 text-sm text-muted focus-visible:outline-2 focus-visible:outline-accent ${danger ? "hover:text-danger" : "hover:text-ink"}`}>
    {children}
  </button>
);

function Flip({ examId, cards, onDone }: { examId: string; cards: Flashcard[]; onDone: () => void }) {
  const { db } = useStore();
  const { busy, error, run } = useTask();
  const [queue, setQueue] = useState(cards);
  const [index, setIndex] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);
  const card = queue[index];
  const rate = (mark: Grade) =>
    run(async () => {
      // A card that came back in the same session was already counted.
      if (index < cards.length) await recordReview(db, examId, card.id, mark, new Date());
      const more = mark === "again" ? [...queue, card] : queue;
      if (index + 1 >= more.length) return onDone();
      setQueue(more);
      setIndex(index + 1);
      setIsFlipped(false);
    });
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between text-sm text-muted">
        <span>Card {index + 1} of {queue.length}</span>
        <RowButton label="Stop reviewing" onClick={onDone}>Stop</RowButton>
      </div>
      <button key={index} type="button" autoFocus onClick={() => setIsFlipped(!isFlipped)} className="flex min-h-52 flex-col items-center justify-center gap-4 rounded-lg border border-line bg-surface p-8 text-center hover:border-accent focus-visible:outline-2 focus-visible:outline-accent">
        <span className="text-xl leading-7 font-semibold whitespace-pre-wrap"><Rich text={card.front} /></span>
        {isFlipped ? <span className="max-w-[60ch] border-t border-line pt-4 text-[17px] leading-7 whitespace-pre-wrap"><Rich text={card.back} /></span> : <span className="text-sm text-muted">Click to turn it over</span>}
      </button>
      <div className="flex min-h-10 justify-center gap-3">{isFlipped && GRADES.map(([mark, label]) => <Button key={mark} disabled={busy} onClick={() => rate(mark)}>{label}</Button>)}</div>
      <ErrorText>{error}</ErrorText>
    </div>
  );
}

function CardForm({ card, onSave, onClose }: { card: Flashcard; onSave: (card: Flashcard) => void; onClose: () => void }) {
  const [form, setForm] = useState(card);
  return (
    <Dialog title="Edit card" onClose={onClose}>
      <form
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          onSave({ ...form, front: form.front.trim(), back: form.back.trim() });
        }}
        className="flex flex-col gap-4"
      >
        <Field label="Front"><textarea rows={2} className={fieldClass} value={form.front} onChange={(e) => setForm({ ...form, front: e.target.value })} /></Field>
        <Field label="Back"><textarea rows={4} className={fieldClass} value={form.back} onChange={(e) => setForm({ ...form, back: e.target.value })} /></Field>
        <div className="flex justify-end gap-3">
          <Button onClick={onClose}>Cancel</Button>
          <Button kind="primary" type="submit" disabled={!form.front.trim() || !form.back.trim()}>Save</Button>
        </div>
      </form>
    </Dialog>
  );
}

type CardsProps = { examId: string; examDate: string | null; cards: Flashcard[]; reviews: ReadonlyMap<string, Review>; onChange: (change: (cards: Flashcard[]) => Flashcard[]) => void };
export function CardsTab({ examId, examDate, cards, reviews, onChange }: CardsProps) {
  const { changed } = useStore();
  const [session, setSession] = useState<Flashcard[]>();
  const [editing, setEditing] = useState<Flashcard>();
  if (!cards.length) return <Empty>No cards yet. Use “Add to this set” to write or paste some.</Empty>;
  if (session) {
    const done = () => {
      setSession(undefined);
      changed();
    };
    return <Flip examId={examId} cards={session} onDone={done} />;
  }
  const { due, fresh } = planFor(cards, reviews, examDate, new Date());
  const today = [...due, ...fresh];
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <Button kind="primary" disabled={!today.length} onClick={() => setSession(today)}>{today.length ? `Review ${today.length} for today` : "Done for today"}</Button>
        <Button onClick={() => setSession(cards)}>Go through all {cards.length}</Button>
      </div>
      <Card>
        <ul className="divide-y divide-line">
          {cards.map((card) => (
            <li key={card.id} className="flex items-start gap-4 px-5 py-3 text-[15px] leading-6">
              <span className="w-1/3 font-medium"><Rich text={card.front} /></span>
              <span className="min-w-0 flex-1"><Rich text={card.back} /></span>
              <span className="shrink-0">
                <RowButton label={`Edit ${card.front}`} onClick={() => setEditing(card)}>Edit</RowButton>
                <RowButton danger label={`Delete ${card.front}`} onClick={() => onChange((all) => all.filter((c) => c.id !== card.id))}>Delete</RowButton>
              </span>
            </li>
          ))}
        </ul>
      </Card>
      {editing && (
        <CardForm
          card={editing}
          onClose={() => setEditing(undefined)}
          onSave={(card) => {
            onChange((all) => all.map((c) => (c.id === card.id ? card : c)));
            setEditing(undefined);
          }}
        />
      )}
    </div>
  );
}

function NoteForm({ note, onSave, onClose }: { note: Note | null; onSave: (note: Note) => void; onClose: () => void }) {
  const [heading, setHeading] = useState(note?.heading ?? "");
  const [text, setText] = useState(note?.points.join("\n") ?? "");
  const points = text.split("\n").map((p) => p.trim()).filter(Boolean);
  return (
    <Dialog wide title={note ? "Edit note" : "New note"} onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onSave({ id: note?.id ?? crypto.randomUUID(), heading: heading.trim(), points });
        }}
        className="flex flex-col gap-4"
      >
        <Field label="Heading"><input className={fieldClass} value={heading} onChange={(e) => setHeading(e.target.value)} /></Field>
        <Field label="Points, one per line"><textarea rows={10} className={fieldClass} value={text} onChange={(e) => setText(e.target.value)} /></Field>
        <div className="flex justify-end gap-3">
          <Button onClick={onClose}>Cancel</Button>
          <Button kind="primary" type="submit" disabled={!points.length}>Save</Button>
        </div>
      </form>
    </Dialog>
  );
}

export function NotesTab({ notes, onChange }: { notes: Note[]; onChange: (change: (notes: Note[]) => Note[]) => void }) {
  const [editing, setEditing] = useState<Note | null>();
  return (
    <div className="flex flex-col items-start gap-4">
      <Button onClick={() => setEditing(null)}>New note</Button>
      {notes.length === 0 && <div className="w-full"><Empty>No notes yet</Empty></div>}
      {notes.map((note) => (
        <Card key={note.id} className="w-full p-5">
          <div className="flex items-start justify-between gap-4">
            <h3 className="text-[17px] leading-6 font-semibold"><Rich text={note.heading || "Note"} /></h3>
            <span className="shrink-0">
              <RowButton label={`Edit note ${note.heading}`} onClick={() => setEditing(note)}>Edit</RowButton>
              <RowButton danger label={`Delete note ${note.heading}`} onClick={() => onChange((all) => all.filter((n) => n.id !== note.id))}>Delete</RowButton>
            </span>
          </div>
          <ul className="mt-2 flex max-w-[72ch] list-disc flex-col gap-1 pl-5 text-[15px] leading-6">
            {note.points.map((point, i) => <li key={i}><Rich text={point} /></li>)}
          </ul>
        </Card>
      ))}
      {editing !== undefined && (
        <NoteForm
          note={editing}
          onClose={() => setEditing(undefined)}
          onSave={(note) => {
            onChange((all) => (all.some((n) => n.id === note.id) ? all.map((n) => (n.id === note.id ? note : n)) : [...all, note]));
            setEditing(undefined);
          }}
        />
      )}
    </div>
  );
}
