export interface Recurrence {
  /** 0 is Sunday. */
  days: number[];
  startDate: string;
  endDate: string;
  startTime: string;
  /** Dates it does not take place, such as a day off. */
  skippedDates?: string[];
}

/** The events that take place on a local date, earliest first. */
export function occurrencesOn<T extends Recurrence>(events: T[], date: string): T[] {
  const weekday = new Date(`${date}T12:00`).getDay();
  return events
    .filter((event) => event.startDate <= date && date <= event.endDate && event.days.includes(weekday) && !event.skippedDates?.includes(date))
    .sort((a, b) => a.startTime.localeCompare(b.startTime));
}
