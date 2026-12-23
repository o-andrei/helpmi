import { type PointerEvent, useId, useState } from "react";
import { calcNumber, type Env, formatValue, withNames, withScope } from "../../study/expr";
import type { BlockOf } from "../../study/types";
import { NO_VALUES, Rich } from "./Rich";
import { COLORS } from "./tones";

const [WIDTH, HEIGHT] = [520, 300];
const BOX = { left: 52, right: 14, top: 14, bottom: 42 };
const SAMPLES = 160;
const plain = (value: number) => formatValue(Number(value.toPrecision(10))).replace(/[{}^]/g, "");

/** Round numbers that divide a range into about `count` parts. */
export function ticks(min: number, max: number, count: number): number[] {
  const rough = (max - min) / count;
  if (!(rough > 0) || !Number.isFinite(rough)) return [min];
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= rough) ?? 10 * power;
  const first = Math.ceil(min / step - 1e-9);
  return Array.from({ length: Math.floor(max / step + 1e-9) - first + 1 }, (_, i) => Number(((first + i) * step).toPrecision(12)));
}

export function Plot({ block, env }: { block: BlockOf<"plot">; env: Env }) {
  const [hover, setHover] = useState<number | null>(null);
  const min = calcNumber(env, block.min);
  const from = calcNumber(env, block.max, 1);
  const max = from > min ? from : min + 1;
  const inside = withNames(env, "x");
  const at = (formula: string, x: number) => calcNumber(withScope(inside, new Map([...env.scope, ["x", x]])), formula, Number.NaN);
  const curves = block.curves.map((curve) => ({
    ...curve,
    values: Array.from({ length: SAMPLES + 1 }, (_, i) => {
      const x = min + ((max - min) * i) / SAMPLES;
      return [x, at(curve.y, x)] as const;
    }),
  }));
  const points = block.points.map((p) => ({ label: p.label, x: calcNumber(env, p.x, Number.NaN), y: calcNumber(env, p.y, Number.NaN) })).filter((p) => p.x >= min && p.x <= max && Number.isFinite(p.y));

  const heights = [...curves.flatMap((c) => c.values.map(([, y]) => y)), ...points.map((p) => p.y)].filter(Number.isFinite).sort((a, b) => a - b);
  // A curve that shoots up, such as 1 / x, should not flatten the rest.
  const trimmed = heights.slice(Math.floor(heights.length * 0.02), Math.ceil(heights.length * 0.98));
  const isWild = trimmed.length > 2 && heights[heights.length - 1] - heights[0] > 8 * (trimmed[trimmed.length - 1] - trimmed[0]);
  const shown = isWild ? trimmed : heights;
  let low = block.yMin === null ? Math.min(0, shown[0] ?? 0) : calcNumber(env, block.yMin);
  let high = block.yMax === null ? Math.max(0, shown[shown.length - 1] ?? 1) : calcNumber(env, block.yMax, 1);
  if (!(high > low)) [low, high] = [low - 1, low + 1];
  if (block.yMax === null && high > 0) high += (high - low) * 0.06;
  if (block.yMin === null && low < 0) low -= (high - low) * 0.06;

  const left = (x: number) => BOX.left + ((x - min) / (max - min)) * (WIDTH - BOX.left - BOX.right);
  const top = (y: number) => HEIGHT - BOX.bottom - ((y - low) / (high - low)) * (HEIGHT - BOX.top - BOX.bottom);
  const inRange = (y: number) => y >= low - (high - low) * 2 && y <= high + (high - low) * 2;
  const path = (values: (readonly [number, number])[]) =>
    values.reduce((d, [x, y], i) => (inRange(y) ? `${d}${i > 0 && inRange(values[i - 1][1]) ? "L" : "M"}${left(x).toFixed(1)} ${top(y).toFixed(1)}` : d), "");
  const onMove = (event: PointerEvent<SVGSVGElement>) => {
    const area = event.currentTarget.getBoundingClientRect();
    const x = min + ((((event.clientX - area.left) / area.width) * WIDTH - BOX.left) / (WIDTH - BOX.left - BOX.right)) * (max - min);
    setHover(x >= min && x <= max ? x : null);
  };
  const clip = useId();

  return (
    <figure className="flex max-w-[640px] flex-col gap-2">
      {block.title && <figcaption className="text-[15px] font-semibold"><Rich text={block.title} /></figcaption>}
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={`${block.title || "Graph"}: ${block.curves.map((c) => c.label || c.y).join(", ")} by ${block.xLabel || "x"}`} className="w-full touch-none text-[12px]" onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
        <defs>
          <clipPath id={clip}>
            <rect x={BOX.left} y={BOX.top - 4} width={WIDTH - BOX.left - BOX.right} height={HEIGHT - BOX.top - BOX.bottom + 8} />
          </clipPath>
        </defs>
        {ticks(low, high, 5).map((y) => (
          <g key={y}>
            <line x1={BOX.left} x2={WIDTH - BOX.right} y1={top(y)} y2={top(y)} className={y === 0 ? "stroke-line-strong" : "stroke-line"} />
            <text x={BOX.left - 8} y={top(y) + 4} textAnchor="end" className="fill-muted">{plain(y)}</text>
          </g>
        ))}
        {ticks(min, max, 6).map((x) => (
          <text key={x} x={left(x)} y={HEIGHT - BOX.bottom + 18} textAnchor="middle" className="fill-muted">{plain(x)}</text>
        ))}
        <text x={(BOX.left + WIDTH - BOX.right) / 2} y={HEIGHT - 4} textAnchor="middle" className="fill-muted">{block.xLabel}</text>
        <text transform={`translate(12 ${(BOX.top + HEIGHT - BOX.bottom) / 2}) rotate(-90)`} textAnchor="middle" className="fill-muted">{block.yLabel}</text>
        {hover !== null && <line x1={left(hover)} x2={left(hover)} y1={BOX.top} y2={HEIGHT - BOX.bottom} className="stroke-line-strong" />}
        <g clipPath={`url(#${clip})`}>
          {curves.map((curve, i) => (
            <path key={i} d={path(curve.values)} fill="none" style={{ stroke: COLORS[curve.tone] }} strokeWidth="2" strokeLinejoin="round" strokeDasharray={i > 3 ? "6 4" : undefined} />
          ))}
        </g>
        {points.map((p, i) => (
          <g key={i}>
            <circle cx={left(p.x)} cy={top(p.y)} r="5" className="fill-ink stroke-surface" strokeWidth="2" />
            <text x={left(p.x)} y={Math.max(12, top(p.y) - 11)} textAnchor={left(p.x) > WIDTH - 90 ? "end" : left(p.x) < 110 ? "start" : "middle"} className="fill-ink font-medium">{p.label}</text>
          </g>
        ))}
      </svg>
      <p className="flex min-h-5 flex-wrap gap-x-4 gap-y-1 text-[13px] text-muted">
        {hover !== null && <span>{block.xLabel || "x"}: <strong className="font-semibold text-ink">{plain(Number(hover.toPrecision(3)))}</strong></span>}
        {(curves.length > 1 || hover !== null) &&
          curves.map((curve, i) => (
            <span key={i} className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="h-0.5 w-4" style={{ backgroundColor: COLORS[curve.tone] }} />
              <Rich text={curve.label || block.yLabel} env={NO_VALUES} />
              {hover !== null && <strong className="font-semibold text-ink">{plain(Number(at(curve.y, hover).toPrecision(4)))}</strong>}
            </span>
          ))}
      </p>
    </figure>
  );
}

export function Bars({ block, env }: { block: BlockOf<"bars">; env: Env }) {
  const values = block.items.map((item) => calcNumber(env, item.value));
  const most = block.max === null ? Math.max(...values.map(Math.abs)) : calcNumber(env, block.max, 1);
  return (
    <figure className="flex max-w-[640px] flex-col gap-3">
      {block.title && <figcaption className="text-[15px] font-semibold"><Rich text={block.title} /></figcaption>}
      <ul className="grid grid-cols-[max-content_minmax(0,1fr)_max-content] items-center gap-x-3 gap-y-2 text-sm">
        {block.items.map((item, i) => (
          <li key={i} className="contents">
            <span className="max-w-44"><Rich text={item.label} /></span>
            <span className="h-4 rounded-r bg-canvas">
              <span className="block h-full rounded-r" style={{ width: `${Math.min(100, Math.max(0, most > 0 ? (Math.abs(values[i]) / most) * 100 : 0))}%`, backgroundColor: values[i] < 0 ? COLORS.red : COLORS.blue }} />
            </span>
            <span className="text-right font-medium"><Rich text={formatValue(values[i])} />{block.unit && ` ${block.unit}`}</span>
          </li>
        ))}
      </ul>
    </figure>
  );
}
