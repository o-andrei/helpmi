import { type CardInput, createEmptyCard, fsrs, Rating } from "ts-fsrs";
import { toLocalDate } from "../domain/due";

export type Grade = "again" | "hard" | "good" | "easy";
export interface Review {
  examId: string;
  itemId: string;
  /** When it should come back. */
  due: string;
  state: CardInput;
  right: number;
  wrong: number;
}

// Whole days only. Something missed comes back within the session anyway.
const scheduler = fsrs({ enable_short_term: false, enable_fuzz: false });
const RATINGS = { again: Rating.Again, hard: Rating.Hard, good: Rating.Good, easy: Rating.Easy } as const;

export function nextReview(state: CardInput | null, grade: Grade, now: Date): { due: string; state: CardInput } {
  const { card } = scheduler.next(state ?? createEmptyCard(now), now, RATINGS[grade]);
  return { due: card.due.toISOString(), state: card };
}

const DAY = 86_400_000;
const NEW_PER_DAY = 15;
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T12:00Z`) - Date.parse(`${from}T12:00Z`)) / DAY);

export interface Plan<T> {
  /** Seen before, and back today. Longest overdue first. */
  due: T[];
  /** Not seen yet, and meant for today. */
  fresh: T[];
  /** Until the exam. Null without a date, or once it has passed. */
  daysLeft: number | null;
}

/** What to study today. New items are spread over the days left, and everything returns once more right before the exam. */
export function planFor<T extends { id: string }>(items: T[], reviews: ReadonlyMap<string, Review>, examDate: string | null, now: Date): Plan<T> {
  const today = toLocalDate(now);
  const until = examDate ? daysBetween(today, examDate) : -1;
  const daysLeft = until >= 0 ? until : null;
  const lastSeen = (review: Review) => (review.state.last_review ? toLocalDate(new Date(review.state.last_review)) : "");
  const isDue = (review: Review) => lastSeen(review) !== today && (toLocalDate(new Date(review.due)) <= today || (daysLeft !== null && daysLeft <= 1));

  const seen = items.flatMap((item) => {
    const review = reviews.get(item.id);
    return review ? [{ item, review }] : [];
  });
  const unseen = items.filter((item) => !reviews.has(item.id));
  const startedToday = seen.filter(({ review }) => review.state.reps === 1 && lastSeen(review) === today).length;
  // The last day is for going over things, so new ones should be done by then.
  const share = daysLeft === null ? NEW_PER_DAY : Math.ceil((unseen.length + startedToday) / Math.max(1, daysLeft));
  return {
    due: seen
      .filter(({ review }) => isDue(review))
      .sort((a, b) => a.review.due.localeCompare(b.review.due))
      .map(({ item }) => item),
    fresh: unseen.slice(0, Math.max(0, share - startedToday)),
    daysLeft,
  };
}

export interface TopicScore {
  topic: string;
  right: number;
  total: number;
  /** Questions in it that were never answered. */
  unseen: number;
}
/** Weakest first, then the ones not tried yet. */
export function topicScores(questions: { id: string; topic: string }[], reviews: ReadonlyMap<string, Review>): TopicScore[] {
  const scores = new Map<string, TopicScore>();
  for (const { id, topic } of questions) {
    const score = scores.get(topic.toLowerCase()) ?? { topic: topic || "No topic", right: 0, total: 0, unseen: 0 };
    const review = reviews.get(id);
    score.right += review?.right ?? 0;
    score.total += (review?.right ?? 0) + (review?.wrong ?? 0);
    score.unseen += Number(!review);
    scores.set(topic.toLowerCase(), score);
  }
  const share = (s: TopicScore) => (s.total ? s.right / s.total : 2);
  return [...scores.values()].sort((a, b) => share(a) - share(b));
}
