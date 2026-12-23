import type { MouseEvent, ReactNode } from "react";
import { formatTime, toLocalDate } from "../domain/due";
import { hourHeight, hourRange, nowOffset, placeEvents, slotAt, toHours } from "../domain/timeGrid";
import { type CalendarItem, EventBlock } from "./CalendarItem";

interface Props {
  /** A week, or a single day, which also shows notes. */
  dates: string[];
  now: Date;
  itemsOn: (date: string) => CalendarItem[];
  labelOf: (date: string) => string;
  /** The day's number and its buttons. */
  dayHeader: (date: string) => ReactNode;
  /** An item without a place in the hours: due that day, or all day. */
  dueItem: (item: CalendarItem) => ReactNode;
  isSelected: (item: CalendarItem) => boolean | undefined;
  onItem: (item: CalendarItem) => void;
  onSlot: (date: string, slot: { startTime: string; endTime: string }) => void;
}

const isTimed = (item: CalendarItem): item is CalendarItem & { kind: "event" } => item.kind === "event" && !item.source.isAllDay;

/** Days with due items and all-day events on top and events below, placed by time. Only the hours in use are shown. */
export function TimeGrid({ dates, now, itemsOn, labelOf, dayHeader, dueItem, isSelected, onItem, onSlot }: Props) {
  const isDay = dates.length === 1;
  const today = toLocalDate(now);
  const days = dates.map((date) => ({ date, items: itemsOn(date) }));
  const inUse = hourRange(days.flatMap((day) => day.items.flatMap((item) => (isTimed(item) ? [item.source] : []))));
  const range = inUse ?? (isDay ? { from: 8, to: 18 } : null);
  const hours = range ? range.to - range.from : 0;
  const perHour = isDay ? hourHeight(hours, 64, 110) : hourHeight(hours);
  const nowTop = range && dates.includes(today) ? nowOffset(range, now) * perHour : null;
  // Outside the hours shown, the line stays at the edge and the time moves to the corner, where it names no hour.
  const isInside = nowTop !== null && nowTop > 0 && nowTop < hours * perHour;
  const nowLabelTop = isInside ? Math.min(Math.max(nowTop - 8, 0), hours * perHour - 16) : null;
  const nowLabel = formatTime(`${now.getHours()}:${now.getMinutes()}`);
  // Each day spans every row, so headers, due items and hours line up across the week.
  const rows = range ? "row-span-3" : "row-span-2";

  const clickSlot = (event: MouseEvent, date: string) => {
    if (event.target !== event.currentTarget || !range) return;
    onSlot(date, slotAt(range.from, (event.clientY - event.currentTarget.getBoundingClientRect().top) / perHour));
  };

  return (
    <div
      className="grid overflow-hidden rounded-lg border border-line bg-surface"
      style={{ gridTemplateColumns: `60px repeat(${dates.length}, minmax(0, 1fr))` }}
    >
      <div className={`grid grid-rows-subgrid ${rows} bg-canvas text-right text-xs text-muted`}>
        <span className="pt-3 pr-1.5 text-[11px] leading-4 font-semibold text-danger">{nowTop !== null && !isInside && nowLabel}</span>
        <span className="border-t border-line p-2">All day</span>
        {range && (
          <div className="relative border-t border-line-strong">
            {Array.from({ length: hours }, (_, i) => i * perHour + 3).map((top, i) =>
              // The current time replaces an hour it would cover.
              nowLabelTop !== null && Math.abs(nowLabelTop - top) < 15 ? null : (
                <span key={top} className="absolute right-2" style={{ top }}>
                  {formatTime(`${range.from + i}:00`).replace(":00", "")}
                </span>
              ),
            )}
            {nowLabelTop !== null && (
              <span
                className="absolute right-1.5 text-[11px] leading-4 font-semibold text-danger"
                style={{ top: nowLabelTop }}
              >
                {nowLabel}
              </span>
            )}
          </div>
        )}
      </div>
      {days.map(({ date, items }) => {
        const isToday = date === today;
        const events = items.filter(isTimed);
        const byId = new Map(events.map((item) => [item.source.id, item]));
        return (
          <div key={date} role="group" aria-label={labelOf(date)} className={`group/day grid min-w-0 grid-cols-1 grid-rows-subgrid border-l border-line ${rows} ${isToday ? "bg-today" : ""}`}>
            <div className="p-2">{dayHeader(date)}</div>
            <ul className={`flex min-h-9 flex-col gap-1 border-t border-line ${isDay ? "p-2" : "p-1"}`}>
              {items
                .filter((item) => !isTimed(item))
                .map((item) => (
                  <li key={item.key}>{dueItem(item)}</li>
                ))}
            </ul>
            {range && (
              <div
                className="relative border-t border-line-strong"
                onClick={(e) => clickSlot(e, date)}
                style={{ height: hours * perHour, backgroundImage: `repeating-linear-gradient(to bottom, transparent 0 ${perHour - 1}px, var(--color-line) ${perHour - 1}px ${perHour}px)` }}
              >
                {placeEvents(events.map((item) => item.source)).map(({ event, lane, lanes }) => {
                  const item = byId.get(event.id) as CalendarItem & { kind: "event" };
                  return (
                    <EventBlock
                      key={item.key}
                      item={item}
                      detailed={isDay}
                      narrow={lanes > 1}
                      selected={isSelected(item)}
                      onClick={() => onItem(item)}
                      style={{
                        top: (toHours(event.startTime) - range.from) * perHour,
                        height: (toHours(event.endTime) - toHours(event.startTime)) * perHour - 2,
                        left: `calc(${(lane / lanes) * 100}% + 2px)`,
                        width: `calc(${100 / lanes}% - 4px)`,
                      }}
                    />
                  );
                })}
                {nowTop !== null && (
                  <div
                    aria-hidden="true"
                    className={`pointer-events-none absolute inset-x-0 bg-danger ${isToday ? "h-0.5" : "h-px opacity-30"}`}
                    style={{ top: Math.min(nowTop, hours * perHour - 2) }}
                  />
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
