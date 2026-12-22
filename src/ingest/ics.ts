import ICAL from "ical.js";
import type { AssignmentDraft } from "./draft";

export class IcsParseError extends Error {}

/** The UTC instant of a wall-clock time in a named zone. */
function zonedToUtc(time: ICAL.Time, timeZone: string): Date {
  const wall = Date.UTC(time.year, time.month - 1, time.day, time.hour, time.minute, time.second);
  const shown = (instant: number) => {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric",
    }).formatToParts(instant);
    const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
    return Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  };
  // The second pass corrects the offset when the first guess lands across a clock change.
  const guess = wall - (shown(wall) - wall);
  return new Date(guess - (shown(guess) - wall));
}

function readDue(event: ICAL.Component): string | null {
  const property = event.getFirstProperty("dtstart");
  const time = property?.getFirstValue();
  if (!property || !(time instanceof ICAL.Time)) return null;
  if (time.isDate) return time.toString();
  const zone = property.getFirstParameter("tzid");
  let instant = time.toJSDate();
  if (zone) {
    try {
      instant = zonedToUtc(time, zone);
    } catch {
      // An unknown zone name: keep the local reading of the time.
    }
  }
  return instant.toISOString().replace(/\.\d+Z$/, "Z");
}

const text = (event: ICAL.Component, name: string) => String(event.getFirstPropertyValue(name) ?? "").trim();

/** Reads the assignments in a Canvas calendar feed. */
export function parseCanvasIcs(ics: string): AssignmentDraft[] {
  let calendar: ICAL.Component;
  try {
    calendar = new ICAL.Component(ICAL.parse(ics.trim()) as [string, unknown[], unknown[]]);
  } catch {
    throw new IcsParseError("Not a calendar feed");
  }
  if (calendar.name !== "vcalendar") throw new IcsParseError("Not a calendar feed");

  return calendar
    .getAllSubcomponents("vevent")
    .filter((event) => !text(event, "uid").startsWith("event-calendar-event-"))
    .map((event) => {
      // Canvas writes "Title [Course]".
      const summary = text(event, "summary");
      const match = /^(.*\S)\s*\[([^\]]+)\]$/s.exec(summary);
      return {
        externalId: text(event, "uid") || null,
        title: match?.[1] ?? (summary || "Untitled"),
        description: text(event, "description"),
        dueAt: readDue(event),
        courseHint: match?.[2] ?? null,
        weight: null,
      };
    });
}
