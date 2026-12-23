import type { CSSProperties } from "react";
import type { Assignment } from "../db/assignments";
import type { RecurringEvent } from "../db/events";
import type { Exam } from "../db/exams";
import { formatTime } from "../domain/due";

/** One thing on one day. A weekly event has an item for every day it takes place. */
export type CalendarItem = { key: string; date: string; title: string; code: string; color?: string } & (
  | { kind: "assignment"; source: Assignment; time: string }
  | { kind: "event"; source: RecurringEvent }
  | { kind: "exam"; source: Exam }
);

type Props = { item: CalendarItem; selected?: boolean; onClick: () => void; style?: CSSProperties; block?: boolean };

/** `block` is the larger form used in the week's time grid. */
export function CalendarButton({ item, selected, onClick, style, block }: Props) {
  const color = item.color ?? "var(--color-muted)";
  const done = item.kind === "assignment" && item.source.status === "done";
  const times = item.kind === "event" ? `${formatTime(item.source.startTime)} – ${formatTime(item.source.endTime)}` : item.kind === "assignment" ? item.time : "";
  return (
    <button
      type="button"
      title={[item.code, item.title, times].filter(Boolean).join(" · ")}
      aria-pressed={selected}
      onClick={onClick}
      style={{ ...style, borderLeftColor: color, backgroundColor: `color-mix(in srgb, ${color} 15%, var(--color-surface))` }}
      className={`overflow-hidden rounded-md border-l-[3px] text-left text-[13px] leading-4 font-medium text-ink hover:brightness-95 focus-visible:outline-2 focus-visible:outline-accent aria-pressed:outline-2 aria-pressed:outline-accent ${
        block ? "absolute flex flex-col px-1.5 py-1" : "block w-full px-1.5 py-1"
      } ${done ? "opacity-60" : ""}`}
    >
      <span className={`block truncate ${done ? "line-through" : ""}`}>
        {item.kind === "exam" && <span className="font-semibold text-accent">Exam </span>}
        {item.kind === "event" && item.code && <span className="font-semibold">{item.code} </span>}
        <span>{item.title}</span>
      </span>
      {block && <span className="block truncate text-xs leading-4 font-normal">{times}</span>}
    </button>
  );
}
