interface Timed {
  startTime: string;
  endTime: string;
}

/** Hours since midnight. "10:30" is 10.5. */
export function toHours(time: string): number {
  const [hour, minute] = time.split(":").map(Number);
  return hour + minute / 60;
}

/** The whole hours that hold every event, so a week shows no empty mornings or evenings. */
export function hourRange(events: Timed[]): { from: number; to: number } | null {
  if (!events.length) return null;
  return {
    from: Math.floor(Math.min(...events.map((e) => toHours(e.startTime)))),
    to: Math.ceil(Math.max(...events.map((e) => toHours(e.endTime)))),
  };
}

/** Pixels per hour. A long day is condensed to fit the screen, down to where a 50-minute class still reads well. */
export const hourHeight = (hours: number, min = 48, max = 84): number => Math.min(max, Math.max(min, Math.round(540 / hours)));

/** How many hours below the top the current time belongs, kept within the grid. */
export const nowOffset = ({ from, to }: { from: number; to: number }, now: Date): number =>
  Math.min(Math.max(now.getHours() + now.getMinutes() / 60, from), to) - from;

/** Puts events that overlap side by side. Expects them sorted by start time. */
export function placeEvents<T extends Timed>(events: T[]): { event: T; lane: number; lanes: number }[] {
  const placed: { event: T; lane: number; lanes: number }[] = [];
  let group: typeof placed = [];
  let laneEnds: string[] = [];
  const closeGroup = () => {
    for (const item of group) item.lanes = laneEnds.length;
    placed.push(...group);
    [group, laneEnds] = [[], []];
  };
  for (const event of events) {
    if (laneEnds.every((end) => end <= event.startTime)) closeGroup();
    const free = laneEnds.findIndex((end) => end <= event.startTime);
    const lane = free < 0 ? laneEnds.length : free;
    laneEnds[lane] = event.endTime;
    group.push({ event, lane, lanes: 1 });
  }
  closeGroup();
  return placed;
}

const toTime = (hours: number) => {
  const minutes = Math.min(Math.round(hours * 60), 23 * 60 + 59);
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
};

/** The hour to offer when someone clicks an empty spot, `hours` below the top of the grid. */
export function slotAt(from: number, hours: number): Timed {
  const start = Math.floor((from + hours) * 2) / 2;
  return { startTime: toTime(start), endTime: toTime(start + 1) };
}
