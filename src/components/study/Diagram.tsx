import { type KeyboardEvent, useId, useState } from "react";
import { calc, calcNumber, type Env, fill, isTrue, withNames, withScope } from "../../study/expr";
import { type BlockOf, type Shape, TONES } from "../../study/types";
import { Rich } from "./Rich";
import { COLORS } from "./tones";

/** Enough for a crowd of particles, and few enough to redraw while a slider moves. */
const MAX_COPIES = 200;

const counted = (env: Env, id: string, i: number) => withScope(env, new Map([...env.scope, [id, i]]));
function copies(shape: Shape, env: Env): Env[] {
  if (!shape.repeat) return [env];
  const { id, count } = shape.repeat;
  const inside = withNames(env, id);
  const total = Math.min(MAX_COPIES, Math.max(0, Math.round(calcNumber(env, count))));
  return Array.from({ length: total }, (_, i) => counted(inside, id, i));
}

function Drawn({ shape, env, unit, arrowId }: { shape: Shape; env: Env; unit: number; arrowId: string }) {
  const n = (name: string, otherwise = 0) => (shape.numbers[name] === undefined ? otherwise : calcNumber(env, shape.numbers[name], otherwise));
  const points = shape.points.map(([x, y]) => [calcNumber(env, x), calcNumber(env, y)]);
  const isLine = ["line", "arrow", "polyline"].includes(shape.kind);
  const common = {
    style: { fill: COLORS[shape.fill], stroke: COLORS[shape.stroke] },
    strokeWidth: n("width", isLine ? unit * 1.6 : unit),
    strokeDasharray: shape.isDashed ? `${unit * 4} ${unit * 3}` : undefined,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    opacity: Math.min(1, Math.max(0, n("opacity", 1))),
  };
  const size = (name: string) => Math.max(0, n(name));
  const turn = n("rotate");
  const [cx, cy] =
    shape.kind === "rect"
      ? [n("x") + n("w") / 2, n("y") + n("h") / 2]
      : points.length
        ? [points.reduce((s, p) => s + p[0], 0) / points.length, points.reduce((s, p) => s + p[1], 0) / points.length]
        : shape.numbers.x1
          ? [(n("x1") + n("x2")) / 2, (n("y1") + n("y2")) / 2]
          : [n("x"), n("y")];
  const transform = turn ? `rotate(${turn} ${cx} ${cy})` : undefined;
  switch (shape.kind) {
    case "rect":
      return <rect {...common} x={n("x")} y={n("y")} width={size("w")} height={size("h")} rx={size("r")} transform={transform} />;
    case "circle":
      return <circle {...common} cx={n("x")} cy={n("y")} r={size("r")} />;
    case "ellipse":
      return <ellipse {...common} cx={n("x")} cy={n("y")} rx={size("rx")} ry={size("ry")} transform={transform} />;
    case "line":
    case "arrow":
      return <line {...common} x1={n("x1")} y1={n("y1")} x2={n("x2")} y2={n("y2")} transform={transform} markerEnd={shape.kind === "arrow" ? `url(#${arrowId}-${shape.stroke})` : undefined} />;
    case "polygon":
      return <polygon {...common} points={points.join(" ")} transform={transform} />;
    case "polyline":
      return <polyline {...common} points={points.join(" ")} transform={transform} />;
    case "text":
      return (
        <text x={n("x")} y={n("y")} fontSize={size("size") || unit * 13} textAnchor="middle" dominantBaseline="central" style={{ fill: COLORS[shape.fill === "none" ? "ink" : shape.fill] }} opacity={common.opacity} transform={transform}>
          {/* SVG text has no simple subscripts, so the marks are dropped. */}
          {fill(env, shape.text ?? "").replace(/\*\*|[_^]\{([^}]*)\}/g, "$1")}
        </text>
      );
  }
}

const Arrows = ({ id }: { id: string }) => (
  <defs>
    {TONES.map((tone) => (
      <marker key={tone} id={`${id}-${tone}`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto">
        <path d="M0 0L10 5L0 10z" stroke="none" style={{ fill: COLORS[tone] }} />
      </marker>
    ))}
  </defs>
);
const drawnCopies = (shape: Shape, env: Env, unit: number, arrowId: string) =>
  copies(shape, env)
    .filter((inside) => shape.show === null || isTrue(calc(inside, shape.show)))
    .map((inside, j) => <Drawn key={j} shape={shape} env={inside} unit={unit} arrowId={arrowId} />);

/** The drawing alone and small, without its words, which could not be read. */
export function Thumbnail({ block, env }: { block: BlockOf<"diagram">; env: Env }) {
  const id = useId();
  const unit = block.width / 60;
  return (
    <svg aria-hidden="true" viewBox={`0 0 ${block.width} ${block.height}`} className="h-10 w-12 shrink-0">
      <Arrows id={id} />
      {block.shapes.filter((s) => s.kind !== "text").map((shape, i) => <g key={i}>{drawnCopies(shape, env, unit, id)}</g>)}
    </svg>
  );
}

export function Diagram({ block, env }: { block: BlockOf<"diagram">; env: Env }) {
  const [selected, setSelected] = useState<number | null>(null);
  const arrowId = useId();
  // One screen pixel, roughly, in the diagram's own units.
  const unit = block.width / 520;
  const chosen = selected === null ? null : block.shapes[selected];
  const hasInfo = block.shapes.some((s) => s.info);

  return (
    <figure className="flex flex-col gap-2">
      {block.title && <figcaption className="text-[15px] font-semibold"><Rich text={block.title} /></figcaption>}
      <svg viewBox={`0 0 ${block.width} ${block.height}`} role="group" aria-label={block.title || "Diagram"} className="max-h-[460px] w-full rounded-md border border-line bg-canvas">
        <Arrows id={arrowId} />
        {block.shapes.map((shape, i) => {
          const drawn = drawnCopies(shape, env, unit, arrowId);
          if (!shape.info) return <g key={i}>{drawn}</g>;
          const toggle = () => setSelected(selected === i ? null : i);
          const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== "Enter" && event.key !== " ") return;
            event.preventDefault();
            toggle();
          };
          return (
            <g key={i} role="button" tabIndex={0} aria-label={shape.label || `Part ${i + 1}`} aria-pressed={selected === i} onClick={toggle} onKeyDown={onKeyDown} className={`cursor-pointer outline-none hover:opacity-80 focus-visible:[&>*]:stroke-ink ${selected === i ? "[&>*]:stroke-ink" : ""}`}>
              {drawn}
            </g>
          );
        })}
      </svg>
      {hasInfo && (
        <p aria-live="polite" className="min-h-6 text-sm text-muted">
          {chosen?.info ? (
            <>
              {chosen.label && <strong className="font-semibold text-ink">{chosen.label}: </strong>}
              <Rich text={chosen.info} env={chosen.repeat ? counted(withNames(env, chosen.repeat.id), chosen.repeat.id, 0) : env} />
            </>
          ) : (
            "Click a part to see what it does"
          )}
        </p>
      )}
    </figure>
  );
}
