import { type FormEvent, useMemo, useState } from "react";
import { matchesText, shuffled } from "../../study/grade";
import type { ConceptMap } from "../../study/types";
import { Button, Card, Field, fieldClass, Segmented } from "../ui";
import { Rich } from "./Rich";

type Props = { map: ConceptMap; onChange: (change: (map: ConceptMap) => ConceptMap) => void };
const RELATION = "leads to";

/** Evenly around an ellipse, in percent of the box, starting at the top. */
const placesOf = (map: ConceptMap) =>
  new Map(
    map.nodes.map((node, i) => {
      const angle = (2 * Math.PI * i) / map.nodes.length - Math.PI / 2;
      return [node.id, map.nodes.length === 1 ? { x: 50, y: 50 } : { x: 50 + 39 * Math.cos(angle), y: 50 + 42 * Math.sin(angle) }] as const;
    }),
  );

function Drawing({ map, selected, onSelect, nameOf, toneOf }: { map: ConceptMap; selected: string; onSelect: (id: string) => void; nameOf: (id: string) => string; toneOf?: (id: string) => string }) {
  const places = placesOf(map);
  const touches = (link: ConceptMap["links"][number]) => link.from === selected || link.to === selected;
  return (
    <div className="relative" style={{ height: Math.max(420, map.nodes.length * 34) }}>
      <svg aria-hidden="true" className="absolute inset-0 size-full">
        {map.links.map((link, i) => {
          const [from, to] = [places.get(link.from), places.get(link.to)];
          if (!from || !to) return null;
          return <line key={i} x1={`${from.x}%`} y1={`${from.y}%`} x2={`${to.x}%`} y2={`${to.y}%`} strokeWidth={touches(link) ? 2 : 1} className={touches(link) ? "stroke-accent" : "stroke-line-strong"} />;
        })}
      </svg>
      {map.nodes.map((n) => (
        <button
          key={n.id}
          type="button"
          aria-pressed={n.id === selected}
          onClick={() => onSelect(n.id)}
          style={{ left: `${places.get(n.id)?.x}%`, top: `${places.get(n.id)?.y}%` }}
          className={`absolute max-w-36 min-w-9 -translate-x-1/2 -translate-y-1/2 rounded-md border px-3 py-2 text-sm leading-[18px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${n.id === selected ? "border-accent bg-accent text-on-accent" : (toneOf?.(n.id) ?? "border-line-strong bg-surface")}`}
        >
          <Rich text={nameOf(n.id)} />
        </button>
      ))}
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
    <div className="grid grid-cols-[minmax(0,1fr)_280px]">
      <Drawing map={map} selected={node?.id ?? ""} onSelect={() => {}} nameOf={nameOf} toneOf={(id) => (!results.has(id) ? "border-dashed border-line-strong bg-surface text-muted" : results.get(id) ? "border-good bg-good-soft" : "border-danger bg-danger-soft")} />
      <div className="flex flex-col gap-4 border-l border-line p-5">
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
    onChange((old) => ({ ...old, nodes: [...old.nodes, { id, label, detail: idea.detail.trim() }] }));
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
    <div className="grid grid-cols-[minmax(0,1fr)_280px]">
      {map.nodes.length ? <Drawing map={map} selected={selected} onSelect={setSelected} nameOf={labelOf} /> : <p className="self-center p-8 text-center text-[15px] text-muted">Add your first idea, then link others to it</p>}
      <div className="flex flex-col gap-5 border-l border-line p-5">
        {node && (
          <div aria-live="polite">
            <h3 className="text-[17px] font-semibold"><Rich text={node.label} /></h3>
            {node.detail && <p className="mt-1 text-[15px] leading-6"><Rich text={node.detail} /></p>}
            <ul className="mt-3 flex flex-col gap-1 text-sm text-muted">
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
  );
}

export function MapTab({ map, onChange }: Props) {
  const [mode, setMode] = useState<"edit" | "quiz">("edit");
  const canQuiz = map.nodes.length > 1;
  return (
    <div className="flex flex-col items-start gap-3">
      {canQuiz && <Segmented label="Map mode" options={[["edit", "Explore and edit"], ["quiz", "Quiz me"]]} value={mode} onChange={setMode} />}
      <Card className="w-full">{mode === "quiz" && canQuiz ? <Quiz map={map} /> : <Editor map={map} onChange={onChange} />}</Card>
    </div>
  );
}
