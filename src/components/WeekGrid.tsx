import type { MouseEvent, ReactNode } from "react";
import { formatTime, toLocalDate } from "../domain/due";
import { hourHeight, hourRange, placeEvents, slotAt, toHours } from "../domain/timeGrid";
import { CalendarButton, type CalendarItem } from "./CalendarItem";

interface Props {
  dates: string[];
  itemsOn: (date: string) => CalendarItem[];
  labelOf: (date: string) => string;
  /** The day's number and its buttons. */
  dayHeader: (date: string) => ReactNode;
  isSelected: (item: CalendarItem) => boolean | undefined;
  onItem: (item: CalendarItem) => void;
  onSlot: (date: string, slot: { startTime: string; endTime: string }) => void;
}

/** A week with due items on top and events below, placed by time. Only the hours in use are shown. */
export function WeekGrid({ dates, itemsOn, labelOf, dayHeader, isSelected, onItem, onSlot }: Props) {
  const now = new Date();
  const days = dates.map((date) => ({ date, items: itemsOn(date) }));
  const range = hourRange(days.flatMap((day) => day.items.flatMap((item) => (item.kind === "event" ? [item.source] : []))));
  const hours = range ? range.to - range.from : 0;
  const perHour = hourHeight(hours);
  const nowAt = range ? now.getHours() + now.getMinutes() / 60 - range.from : -1;
  // Each day spans every row, so headers, due items and hours line up across the week.
  const rows = range ? "row-span-3" : "row-span-2";

  const clickSlot = (event: MouseEvent, date: string) => {
    if (event.target !== event.currentTarget || !range) return;
    onSlot(date, slotAt(range.from, (event.clientY - event.currentTarget.getBoundingClientRect().top) / perHour));
  };

  return (
    <div className="grid grid-cols-[52px_repeat(7,minmax(0,1fr))] overflow-hidden rounded-[14px] border border-line bg-surface">
      <div aria-hidden="true" className={`grid grid-rows-subgrid ${rows} bg-canvas text-right text-xs text-muted`}>
        <span />
        <span className="border-t border-line p-2">Due</span>
        {range && (
          <div className="relative border-t border-line-strong">
            {Array.from({ length: hours }, (_, i) => (
              <span key={i} className="absolute right-2" style={{ top: i * perHour + 3 }}>
                {formatTime(`${range.from + i}:00`).replace(":00", "")}
              </span>
            ))}
          </div>
        )}
      </div>
      {days.map(({ date, items }) => {
        const isToday = date === toLocalDate(now);
        const events = items.filter((item) => item.kind === "event");
        const byId = new Map(events.map((item) => [item.source.id, item]));
        return (
          <div key={date} role="group" aria-label={labelOf(date)} className={`group/day grid min-w-0 grid-cols-1 grid-rows-subgrid border-l border-line ${rows} ${isToday ? "bg-today" : ""}`}>
            <div className="p-2">{dayHeader(date)}</div>
            <ul className="flex min-h-9 flex-col gap-1 border-t border-line p-1">
              {items
                .filter((item) => item.kind !== "event")
                .map((item) => (
                  <li key={item.key}>
                    <CalendarButton item={item} selected={isSelected(item)} onClick={() => onItem(item)} />
                  </li>
                ))}
            </ul>
            {range && (
              <div
                className="relative border-t border-line-strong"
                onClick={(e) => clickSlot(e, date)}
                style={{ height: hours * perHour, backgroundImage: `repeating-linear-gradient(to bottom, transparent 0 ${perHour - 1}px, var(--color-line) ${perHour - 1}px ${perHour}px)` }}
              >
                {placeEvents(events.map((item) => item.source)).map(({ event, lane, lanes }) => {
                  const item = byId.get(event.id) as CalendarItem;
                  return (
                    <CalendarButton
                      key={item.key}
                      block
                      item={item}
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
                {isToday && nowAt >= 0 && nowAt <= hours && (
                  <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 h-0.5 bg-danger" style={{ top: nowAt * perHour }} />
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
