import type { CSSProperties } from "react";
import type { Assignment } from "../db/assignments";
import type { RecurringEvent } from "../db/events";
import type { Exam } from "../db/exams";
import { formatTime } from "../domain/due";
import { Checkbox } from "./ui";

/** One thing on one day. A weekly event has an item for every day it takes place. */
export type CalendarItem = { key: string; date: string; title: string; code: string; color?: string; notes: string } & (
  | { kind: "assignment"; source: Assignment; time: string }
  | { kind: "event"; source: RecurringEvent }
  | { kind: "exam"; source: Exam }
);

const FOCUS = "focus-visible:outline-2 focus-visible:outline-accent";
const SELECTED = "outline-2 outline-accent";
const tint = (color: string) => ({ borderLeftColor: color, backgroundColor: `color-mix(in srgb, ${color} 18%, var(--color-surface))` });

interface EntryProps {
  item: CalendarItem;
  /** Undefined when not selecting. */
  selected?: boolean;
  onClick: () => void;
  onTick: (item: CalendarItem & { kind: "assignment" }, done: boolean) => void;
  /** The day view has room for the course and the notes. */
  detailed?: boolean;
}

/** Events are filled with their course's color, assignments are outlined with a box to tick, and exams are solid. */
export function CalendarEntry({ item, selected, onClick, onTick, detailed }: EntryProps) {
  const color = item.color ?? "var(--color-muted)";
  const size = detailed ? "px-3 py-2 text-[15px] leading-5" : "px-1.5 py-0.5 text-xs leading-4";
  const tooltip = [item.code, item.title, item.kind === "assignment" ? item.time : ""].filter(Boolean).join(" · ");
  const code = item.code && <span className="font-semibold">{item.code} </span>;

  if (item.kind === "assignment") {
    const done = item.source.status === "done";
    return (
      <div className={`flex items-start gap-1.5 rounded-md border border-line-strong bg-surface ${size} ${done ? "opacity-60" : ""} ${selected ? SELECTED : ""}`}>
        {selected === undefined && <Checkbox size={detailed ? 18 : 14} color={color} label={item.title} checked={done} onChange={(on) => onTick(item, on)} />}
        <button type="button" title={tooltip} aria-pressed={selected} onClick={onClick} className={`min-w-0 flex-1 rounded text-left font-medium ${FOCUS}`}>
          <span className={`block truncate ${done ? "line-through" : ""}`}>{item.title}</span>
          {detailed && (
            <>
              <span className="block text-[13px] font-normal text-muted">{[item.code, item.time].filter(Boolean).join(" · ")}</span>
              {item.notes && <span className="mt-1 block text-sm font-normal whitespace-pre-line">{item.notes}</span>}
            </>
          )}
        </button>
      </div>
    );
  }
  const isExam = item.kind === "exam";
  return (
    <button
      type="button"
      title={tooltip}
      aria-pressed={selected}
      onClick={onClick}
      style={isExam ? undefined : tint(color)}
      className={`block w-full truncate rounded-md text-left font-medium hover:brightness-95 ${size} ${FOCUS} ${selected ? `${SELECTED} outline-offset-1` : ""} ${
        isExam ? "bg-accent text-on-accent" : "border-l-[3px] text-ink"
      }`}
    >
      {isExam && <span className="font-semibold">Exam </span>}
      {(!isExam || detailed) && code}
      <span>{item.title}</span>
    </button>
  );
}

type BlockProps = {
  item: CalendarItem & { kind: "event" };
  selected?: boolean;
  onClick: () => void;
  detailed?: boolean;
  /** Beside another event, there is only room for the start time. */
  narrow: boolean;
  style: CSSProperties;
};

/** An event in the time grid. */
export function EventBlock({ item, selected, onClick, detailed, narrow, style }: BlockProps) {
  const { startTime, endTime } = item.source;
  const isTight = narrow && !detailed;
  const line = isTight ? "block truncate" : "";
  const times = `${formatTime(startTime)} – ${formatTime(endTime)}`;
  return (
    <button
      type="button"
      title={[item.code, item.title, times].filter(Boolean).join(" · ")}
      aria-pressed={selected}
      onClick={onClick}
      style={{ ...style, ...tint(item.color ?? "var(--color-muted)") }}
      className={`absolute flex gap-5 overflow-hidden rounded-md border-l-[3px] text-left text-ink hover:brightness-95 ${FOCUS} ${selected ? SELECTED : ""} ${
        detailed ? "px-3 py-1.5 text-[15px] leading-5" : isTight ? "px-1 py-1 text-[11px] leading-[14px]" : "px-1.5 py-1 text-[13px] leading-4"
      }`}
    >
      <span className={`min-w-0 ${detailed && item.notes ? "w-56 shrink-0" : "flex-1"}`}>
        <span className="block font-medium break-words">
          {item.code && <span className={`font-semibold ${line}`}>{item.code} </span>}
          <span className={line}>{item.title}</span>
        </span>
        <span className={`block truncate ${isTight ? "" : "text-xs leading-4"}`}>{isTight ? formatTime(startTime) : times}</span>
      </span>
      {detailed && item.notes && <span className="min-w-0 flex-1 text-sm whitespace-pre-line">{item.notes}</span>}
    </button>
  );
}

/** What the looks mean. */
export function CalendarKey() {
  return (
    <div className="ml-auto flex items-center gap-4 text-xs text-muted">
      <span className="flex items-center gap-1.5">
        <span aria-hidden="true" className="h-3.5 w-5 rounded-[4px] border-l-[3px]" style={tint("var(--color-muted)")} />
        Event
      </span>
      <span className="flex items-center gap-1.5">
        <span aria-hidden="true" className="size-3.5 rounded-[4px] border-[1.5px] border-muted bg-surface" />
        Assignment
      </span>
      <span className="flex items-center gap-1.5">
        <span aria-hidden="true" className="h-3.5 w-5 rounded-[4px] bg-accent" />
        Exam
      </span>
    </div>
  );
}
