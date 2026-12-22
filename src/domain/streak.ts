import { toLocalDate } from "./due";

const dayBefore = (date: string) => {
  const [year, month, day] = date.split("-").map(Number);
  return toLocalDate(new Date(year, month - 1, day - 1));
};

/** Days in a row with study logged, ending today, or yesterday if today has nothing yet. */
export function currentStreak(dates: string[], today: string): number {
  const logged = new Set(dates);
  let day = logged.has(today) ? today : dayBefore(today);
  let streak = 0;
  while (logged.has(day)) {
    streak++;
    day = dayBefore(day);
  }
  return streak;
}
