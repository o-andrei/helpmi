import { type CSSProperties, type FormEvent, useMemo, useState } from "react";
import { matchesText, shuffled } from "../../study/grade";
import { CARD_HEIGHT, layOut } from "../../study/mapLayout";
import type { ConceptMap, Idea } from "../../study/types";
import { Button, Card, Field, fieldClass, Segmented } from "../ui";
import { Figure } from "./Blocks";
import { Thumbnail } from "./Diagram";
import { NO_VALUES, Rich } from "./Rich";
import { COLORS } from "./tones";

type Props = { map: ConceptMap; onChange: (change: (map: ConceptMap) => ConceptMap) => void };
const RELATION = "leads to";

const TONE_ORDER = ["blue", "amber", "purple", "green", "red"] as const;
/** Colors never repeat. Branches past the fifth are gray and told apart by name. */
const toneOf = (branch: number) => COLORS[TONE_ORDER[branch] ?? "muted"];
/** Percent of the width: where a column of ideas ends, where its bracket is, and where the main idea begins. */
const [COLUMN, BRACKET, MIDDLE] = [31, 32.5, 37];

type DrawingProps = { map: ConceptMap; selected: string; onSelect: (id: string) => void; nameOf?: (id: string) => string; toneOfIdea?: (id: string) => string };

function Drawing({ map, selected, onSelect, nameOf, toneOfIdea }: DrawingProps) {
  const { center, branches, height } = useMemo(() => layOut(map), [map]);
  if (!center) return null;
  // On a tall map the main idea stays near the top, where it is seen first.
  const middle = Math.min(height / 2, 200);
  const onSide = (side: "left" | "right", x: number) => (side === "left" ? x : 100 - x);
  const places = new Map(branches.flatMap((b) => b.ideas.map(({ idea, top }) => [idea.id, { x: onSide(b.side, BRACKET), y: top + CARD_HEIGHT / 2, side: b.side }] as const)));
  const curve = (x1: number, y1: number, x2: number, y2: number, bend: number) => `M${x1} ${y1}C${bend} ${y1} ${bend} ${y2} ${x2} ${y2}`;
  const pathOf = ({ from, to }: ConceptMap["links"][number]) => {
    const [a, b] = [places.get(from), places.get(to)];
    if (a && b) return curve(a.x, a.y, b.x, b.y, a.side === b.side ? onSide(a.side, 42) : 50);
    const place = a ?? b;
    return place && curve(onSide(place.side, MIDDLE), middle, place.x, place.y, onSide(place.side, 35));
  };
  const linked = new Set(map.links.flatMap((l) => (l.from === selected ? [l.to] : l.to === selected ? [l.from] : [])));
  const card = (idea: Idea, className: string, style: CSSProperties) => (
    <button
      key={idea.id}
      type="button"
      aria-pressed={idea.id === selected}
      onClick={() => onSelect(idea.id)}
      style={style}
      className={`absolute flex items-center gap-2 rounded-md border px-3 text-left text-sm leading-[18px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${toneOfIdea?.(idea.id) ?? (idea.id === selected ? "border-accent bg-accent-soft" : linked.has(idea.id) ? "border-accent bg-surface" : "border-line-strong bg-surface hover:border-accent")} ${className}`}
    >
      {!nameOf && idea.figure?.type === "diagram" && <Thumbnail block={idea.figure} env={NO_VALUES} />}
      <span className="line-clamp-2 min-w-0"><Rich text={nameOf?.(idea.id) ?? idea.label} /></span>
    </button>
  );
  return (
    <div className="p-5">
      <div className="relative" style={{ height }}>
        <svg aria-hidden="true" viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" fill="none" className="absolute inset-0 size-full overflow-visible [&_path]:[vector-effect:non-scaling-stroke]">
          {map.links.filter((l) => places.has(l.from) && places.has(l.to)).map((l, i) => <path key={i} d={pathOf(l)} className="stroke-line-strong" />)}
          {branches.map((b, i) => {
            const x = onSide(b.side, BRACKET);
            return (
              <g key={i} strokeWidth="2" style={{ stroke: toneOf(i) }}>
                <path d={curve(onSide(b.side, MIDDLE), middle, x, b.top + b.height / 2, onSide(b.side, 35))} />
                <path d={`M${x} ${b.top}V${b.top + b.height}`} />
              </g>
            );
          })}
          {map.links.filter((l) => l.from === selected || l.to === selected).map((l, i) => <path key={i} d={pathOf(l)} strokeWidth="2" className="stroke-accent" />)}
        </svg>
        {card(center, "min-h-16 -translate-y-1/2 justify-center text-center text-[15px]! font-semibold!", { top: middle, left: `${MIDDLE}%`, width: `${100 - 2 * MIDDLE}%` })}
        {branches.map((b, i) => (
          <div key={i} role="group" aria-label={b.name || undefined}>
            {b.name && (
              <p className="absolute flex items-center gap-2 truncate text-[13px] leading-5 font-semibold" style={{ top: b.top, [b.side]: 0, width: `${COLUMN}%` }}>
                <span aria-hidden="true" className="size-2 shrink-0 rounded-full" style={{ background: toneOf(i) }} />
                <Rich text={b.name} />
              </p>
            )}
            {b.ideas.map(({ idea, top }) => card(idea, "", { top, [b.side]: 0, width: `${COLUMN}%`, height: CARD_HEIGHT }))}
          </div>
        ))}
      </div>
    </div>
  );
}

const PANEL = "sticky top-0 flex max-h-screen flex-col gap-4 self-start overflow-y-auto p-5";
const SPLIT = "grid grid-cols-[minmax(0,1fr)_320px] [&>:last-child]:border-l [&>:last-child]:border-line";

/** Click through the map: what each idea is, what is worth knowing about it and what it is tied to. */
function Explore({ map }: { map: ConceptMap }) {
  const [selected, setSelected] = useState(() => layOut(map).center?.id ?? "");
  const idea = map.nodes.find((n) => n.id === selected) ?? map.nodes[0];
  const links = map.links.filter((l) => l.from === idea.id || l.to === idea.id);
  const name = (id: string) => {
    const label = <Rich text={map.nodes.find((n) => n.id === id)?.label ?? ""} />;
    return id === idea.id ? <span className="font-medium">{label}</span> : <button type="button" onClick={() => setSelected(id)} className="rounded font-medium text-accent underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-accent">{label}</button>;
  };
  return (
    <div className={SPLIT}>
      <Drawing map={map} selected={idea.id} onSelect={setSelected} />
      <div>
        <div key={idea.id} aria-live="polite" className={PANEL}>
          <div>
            {idea.group && <p className="text-[13px] font-medium text-muted"><Rich text={idea.group} /></p>}
            <h3 className="text-[17px] leading-6 font-semibold"><Rich text={idea.label} /></h3>
            {idea.detail && <p className="mt-1 text-[15px] leading-6"><Rich text={idea.detail} /></p>}
          </div>
          {idea.figure && <Figure block={idea.figure} env={NO_VALUES} />}
          {idea.notes.length > 0 && (
            <div>
              <h4 className="text-sm font-medium text-muted">Worth knowing</h4>
              <ul className="mt-1 flex list-disc flex-col gap-1 pl-5 text-[15px] leading-6">{idea.notes.map((note, i) => <li key={i}><Rich text={note} /></li>)}</ul>
            </div>
          )}
          {links.length > 0 && (
            <div>
              <h4 className="text-sm font-medium text-muted">Linked to</h4>
              <ul className="mt-1 flex flex-col gap-1 text-[15px] leading-6">{links.map((l, i) => <li key={i}>{name(l.from)} {l.label || RELATION} {name(l.to)}</li>)}</ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** The labels are hidden, and the links with their descriptions are the clues. */
function Quiz({ map }: { map: ConceptMap }) {
  const [round, setRound] = useState(0);
  const order = useMemo(() => shuffled(map.nodes), [map, round]);
  const [index, setIndex] = useState(0);
  const [text, setText] = useState("");
  const [results, setResults] = useState<ReadonlyMap<string, boolean>>(new Map());
  const node = order[index];
  const isOver = !node;
  const labelOf = (id: string) => map.nodes.find((n) => n.id === id)?.label ?? "";
  const nameOf = (id: string) => (results.has(id) ? labelOf(id) : id === node?.id ? "?" : "–");
  const answer = (typed: string) => {
    setResults(new Map([...results, [node.id, matchesText(typed, [node.label])]]));
    setText("");
    setIndex(index + 1);
  };
  const last = order[index - 1];
  const right = [...results.values()].filter(Boolean).length;
  return (
    <div className={SPLIT}>
      <Drawing map={map} selected={node?.id ?? ""} onSelect={() => {}} nameOf={nameOf} toneOfIdea={(id) => (!results.has(id) ? "border-dashed border-line-strong bg-surface text-muted" : results.get(id) ? "border-good bg-good-soft" : "border-danger bg-danger-soft")} />
      <div>
      <div className={PANEL}>
        {last && (
          <p role="status" className="text-[15px]">
            <strong className={`font-semibold ${results.get(last.id) ? "text-good" : "text-danger"}`}>{results.get(last.id) ? "Right" : "Not quite"}</strong>: {last.label}
          </p>
        )}
        {isOver ? (
          <>
            <p className="text-[17px] font-semibold">{right} of {order.length} right</p>
            <Button
              onClick={() => {
                setRound(round + 1);
                setIndex(0);
                setResults(new Map());
              }}
            >
              Go again
            </Button>
          </>
        ) : (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (text.trim()) answer(text);
            }}
            className="flex flex-col gap-3"
          >
            <p className="text-sm text-muted">Idea {index + 1} of {order.length}</p>
            <p className="text-[15px] leading-6 font-medium"><Rich text={node.detail || "Which idea fits here?"} /></p>
            <ul className="flex flex-col gap-1 text-sm text-muted">
              {map.links.filter((l) => l.from === node.id || l.to === node.id).map((l, i) => (
                <li key={i}>{l.from === node.id ? "?" : labelOf(l.from)} {l.label || RELATION} {l.to === node.id ? "?" : labelOf(l.to)}</li>
              ))}
            </ul>
            <input key={index} aria-label="Name of this idea" autoFocus autoComplete="off" className={fieldClass} value={text} onChange={(e) => setText(e.target.value)} />
            <div className="flex gap-3">
              <Button kind="primary" type="submit" disabled={!text.trim()}>Check</Button>
              <Button onClick={() => answer("")}>I don’t know</Button>
            </div>
          </form>
        )}
      </div>
      </div>
    </div>
  );
}

const linesOf = (text: string) => text.split("\n").map((line) => line.trim()).filter(Boolean);
/** Changes what an idea says. */
function IdeaForm({ idea, groups, onSave }: { idea: Idea; groups: string[]; onSave: (idea: Idea) => void }) {
  const [form, setForm] = useState({ label: idea.label, group: idea.group, detail: idea.detail, notes: idea.notes.join("\n") });
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (form.label.trim()) onSave({ ...idea, label: form.label.trim(), group: form.group.trim(), detail: form.detail.trim(), notes: linesOf(form.notes) });
      }}
      className="mt-3 flex flex-col gap-2"
    >
      <Field label="Name"><input className={fieldClass} value={form.label} onChange={set("label")} /></Field>
      <Field label="Branch"><input list="map-branches" className={fieldClass} value={form.group} onChange={set("group")} /></Field>
      <datalist id="map-branches">{groups.map((g) => <option key={g} value={g} />)}</datalist>
      <Field label="Meaning"><textarea rows={2} className={fieldClass} value={form.detail} onChange={set("detail")} /></Field>
      <Field label="Notes, one per line"><textarea rows={3} className={fieldClass} value={form.notes} onChange={set("notes")} /></Field>
      <Button type="submit" disabled={!form.label.trim()}>Save idea</Button>
    </form>
  );
}

function Editor({ map, onChange }: Props) {
  const [selected, setSelected] = useState(map.nodes[0]?.id ?? "");
  const [idea, setIdea] = useState({ label: "", detail: "" });
  const [link, setLink] = useState({ to: "", label: "" });
  const labelOf = (id: string) => map.nodes.find((n) => n.id === id)?.label ?? "";
  const node = map.nodes.find((n) => n.id === selected);
  const others = map.nodes.filter((n) => n.id !== selected);

  const addIdea = (event: FormEvent) => {
    event.preventDefault();
    const label = idea.label.trim();
    if (!label) return;
    const id = crypto.randomUUID();
    onChange((old) => ({ ...old, nodes: [...old.nodes, { id, label, detail: idea.detail.trim(), group: node?.group ?? "", notes: [], figure: null }] }));
    setIdea({ label: "", detail: "" });
    setSelected(id);
  };
  const addLink = (event: FormEvent) => {
    event.preventDefault();
    if (!link.to) return;
    onChange((old) => ({ ...old, links: [...old.links, { from: selected, to: link.to, label: link.label.trim() }] }));
    setLink({ to: "", label: "" });
  };
  return (
    <div className={SPLIT}>
      {map.nodes.length ? <Drawing map={map} selected={selected} onSelect={setSelected} /> : <p className="self-center p-8 text-center text-[15px] text-muted">Add your first idea, then link others to it</p>}
      <div>
      <div className={PANEL}>
        {node && (
          <div aria-live="polite">
            <h3 className="text-[17px] font-semibold"><Rich text={node.label} /></h3>
            <IdeaForm
              key={node.id}
              idea={node}
              groups={[...new Set(map.nodes.map((n) => n.group).filter(Boolean))]}
              onSave={(saved) => onChange((old) => ({ ...old, nodes: old.nodes.map((n) => (n.id === saved.id ? saved : n)) }))}
            />
            <ul className="mt-4 flex flex-col gap-1 text-sm text-muted">
              {map.links.map((l, i) =>
                l.from === selected || l.to === selected ? (
                  <li key={i} className="flex items-start justify-between gap-2">
                    <span>{labelOf(l.from)} {l.label || RELATION} {labelOf(l.to)}</span>
                    <button type="button" aria-label={`Remove link between ${labelOf(l.from)} and ${labelOf(l.to)}`} onClick={() => onChange((old) => ({ ...old, links: old.links.filter((_, j) => j !== i) }))} className="rounded px-1.5 text-lg leading-5 hover:text-danger focus-visible:outline-2 focus-visible:outline-accent">×</button>
                  </li>
                ) : null,
              )}
            </ul>
            {others.length > 0 && (
              <form onSubmit={addLink} className="mt-3 flex flex-col gap-2">
                <input aria-label="How they are linked" placeholder="produces, is part of…" className={fieldClass} value={link.label} onChange={(e) => setLink({ ...link, label: e.target.value })} />
                <select aria-label="Link to" className={fieldClass} value={link.to} onChange={(e) => setLink({ ...link, to: e.target.value })}>
                  <option value="">Link to…</option>
                  {others.map((n) => <option key={n.id} value={n.id}>{n.label}</option>)}
                </select>
                <Button type="submit" disabled={!link.to}>Add link</Button>
              </form>
            )}
            <Button
              kind="danger"
              className="mt-2 w-full"
              onClick={() => {
                onChange((old) => ({ nodes: old.nodes.filter((n) => n.id !== selected), links: old.links.filter((l) => l.from !== selected && l.to !== selected) }));
                setSelected(others[0]?.id ?? "");
              }}
            >
              Delete idea
            </Button>
          </div>
        )}
        <form onSubmit={addIdea} className="flex flex-col gap-2 border-t border-line pt-4 first:border-0 first:pt-0">
          <Field label="New idea">
            <input className={fieldClass} value={idea.label} onChange={(e) => setIdea({ ...idea, label: e.target.value })} />
          </Field>
          <input aria-label="What it means" placeholder="What it means (optional)" className={fieldClass} value={idea.detail} onChange={(e) => setIdea({ ...idea, detail: e.target.value })} />
          <Button type="submit" disabled={!idea.label.trim()}>Add idea</Button>
        </form>
      </div>
      </div>
    </div>
  );
}

export function MapTab({ map, onChange }: Props) {
  const [mode, setMode] = useState<"explore" | "edit" | "quiz">("explore");
  const current = map.nodes.length > 1 ? mode : "edit";
  /** Someone building a map by hand goes on editing it. */
  const edit: Props["onChange"] = (update) => {
    setMode("edit");
    onChange(update);
  };
  return (
    <div className="flex flex-col items-start gap-3">
      {map.nodes.length > 1 && <Segmented label="Map mode" options={[["explore", "Explore"], ["edit", "Edit"], ["quiz", "Quiz me"]]} value={current} onChange={setMode} />}
      <Card className="w-full">{current === "quiz" ? <Quiz map={map} /> : current === "explore" ? <Explore map={map} /> : <Editor map={map} onChange={edit} />}</Card>
    </div>
  );
}
