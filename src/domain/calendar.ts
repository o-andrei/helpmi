import { toLocalDate } from "./due";

/** Sunday-first weeks of local dates. Days outside the month are null. */
export function monthWeeks(year: number, month: number): (string | null)[][] {
  const lead = new Date(year, month, 1).getDay();
  const days = new Date(year, month + 1, 0).getDate();
  const weeks = Math.ceil((lead + days) / 7);
  return Array.from({ length: weeks }, (_, week) =>
    Array.from({ length: 7 }, (_, weekday) => {
      const day = week * 7 + weekday - lead + 1;
      return day >= 1 && day <= days ? toLocalDate(new Date(year, month, day)) : null;
    }),
  );
}

/** The seven local dates of the Sunday-to-Saturday week containing `day`. */
export function weekOf(day: Date): string[] {
  return Array.from({ length: 7 }, (_, i) =>
    toLocalDate(new Date(day.getFullYear(), day.getMonth(), day.getDate() - day.getDay() + i)),
  );
}
