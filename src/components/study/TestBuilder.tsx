import { type ReactNode, useState } from "react";
import { canAsk, DEFAULT_SETTINGS, matching, pickFor, type TestSettings, topicOf } from "../../study/mockTest";
import type { Review } from "../../study/schedule";
import type { Question } from "../../study/types";
import { Button, Card, Checkbox, Field, fieldClass, Segmented } from "../ui";
import { TYPE_LABELS } from "./AskAi";
import { Rich } from "./Rich";

const KEY = "helpmi-test";
/** The last test's settings, except what it left out, which would be easy to miss the next time. */
function lastSettings(): TestSettings {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<TestSettings>;
    return { ...DEFAULT_SETTINGS, ...saved, from: DEFAULT_SETTINGS.from, without: DEFAULT_SETTINGS.without };
  } catch {
    return DEFAULT_SETTINGS;
  }
}
const LEVELS = [
  [1, "Warm-up"],
  [2, "Exam level"],
  [3, "Harder"],
] as const;

/** Things to leave out of the test by switching them off. */
function Chips<T extends string | number>({ label, options, off, onChange }: { label: string; options: { value: T; text: string; count: number }[]; off: T[]; onChange: (off: T[]) => void }) {
  if (options.length < 2) return null;
  return (
    <Setting label={label}>
      <span role="group" aria-label={label} className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto p-0.5">
        {options.map(({ value, text, count }) => {
          const isOn = !off.includes(value);
          return (
            <button key={value} type="button" aria-pressed={isOn} onClick={() => onChange(isOn ? [...off, value] : off.filter((o) => o !== value))} className={`rounded-md border px-2.5 py-1 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-accent ${isOn ? "border-accent bg-accent-soft text-accent" : "border-line text-muted line-through"}`}>
              <Rich text={text} /> <span className="text-xs">{count}</span>
            </button>
          );
        })}
      </span>
    </Setting>
  );
}
const Setting = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="grid grid-cols-[140px_minmax(0,1fr)] items-center gap-4">
    <span className="text-sm font-medium text-muted">{label}</span>
    <span className="flex flex-wrap items-center gap-3">{children}</span>
  </div>
);

type Props = { questions: Question[]; reviews: ReadonlyMap<string, Review>; onStart: (questions: Question[], settings: TestSettings) => void };

export function TestBuilder({ questions, reviews, onStart }: Props) {
  const [settings, setSettings] = useState(lastSettings);
  const [showsMore, setShowsMore] = useState(false);
  const set = (patch: Partial<TestSettings>) => setSettings({ ...settings, ...patch });
  const leaveOut = (patch: Partial<TestSettings["without"]>) => set({ without: { ...settings.without, ...patch } });
  const { style, without } = settings;

  const pool = matching(questions, reviews, settings);
  const count = Math.min(pool.length, Math.max(1, Math.floor(settings.count ?? 20) || 1));
  const fitting = pool.filter((q) => canAsk(q, style, questions)).length;
  const tally = <T extends string | number>(valueOf: (q: Question) => T) => {
    const counts = new Map<T, number>();
    for (const q of questions) counts.set(valueOf(q), (counts.get(valueOf(q)) ?? 0) + 1);
    return counts;
  };
  const start = () => {
    const minutes = settings.minutes === null ? null : Math.min(300, Math.max(1, settings.minutes || 1));
    const chosen = { ...settings, minutes };
    localStorage.setItem(KEY, JSON.stringify(chosen));
    onStart(pickFor(pool, count, settings.order), chosen);
  };

  return (
    <Card className="flex flex-col gap-4 p-5">
      <div>
        <h3 className="text-[17px] leading-6 font-semibold">Mock test</h3>
        <p className="text-sm text-muted">Set it up like the real one. Every answer comes with an explanation.</p>
      </div>
      <Setting label="Length">
        <input aria-label="Questions" type="number" min="1" max={pool.length} className={`${fieldClass} w-20!`} value={(settings.count ?? Math.min(20, pool.length)) || ""} onChange={(e) => set({ count: Number(e.target.value) })} />
        <span className="text-sm text-muted">questions</span>
        <label className="ml-3 flex cursor-pointer items-center gap-2 text-sm">
          <Checkbox label="Time limit" checked={settings.minutes !== null} onChange={(on) => set({ minutes: on ? 30 : null })} />
          Time limit
        </label>
        {settings.minutes !== null && (
          <>
            <input aria-label="Minutes" type="number" min="1" max="300" className={`${fieldClass} w-20!`} value={settings.minutes || ""} onChange={(e) => set({ minutes: Number(e.target.value) })} />
            <span className="text-sm text-muted">minutes</span>
          </>
        )}
      </Setting>
      <Setting label="Answers">
        <Segmented label="Answers" options={[["written", "Mixed"], ["choice", "Multiple choice"], ["typed", "Typed"]]} value={style} onChange={(value) => set({ style: value })} />
        {style !== "written" && fitting < pool.length && <span className="text-sm text-muted">{pool.length - fitting} of {pool.length} cannot be asked this way and stay as they are</span>}
      </Setting>
      <Setting label="Check my work">
        <Segmented label="Check my work" options={[["end", "At the end"], ["each", "After each question"]]} value={settings.checks} onChange={(checks) => set({ checks })} />
        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <Checkbox label="Allow hints" checked={settings.hasHints} onChange={(hasHints) => set({ hasHints })} />
          Allow hints
        </label>
      </Setting>
      {showsMore && (
        <>
          <Chips label="Types" options={[...tally((q) => q.type)].map(([value, n]) => ({ value, text: TYPE_LABELS[value], count: n }))} off={without.types} onChange={(types) => leaveOut({ types })} />
          <Chips label="Difficulty" options={LEVELS.map(([value, text]) => ({ value: value as number, text, count: tally((q) => q.difficulty as number).get(value) ?? 0 })).filter((o) => o.count)} off={without.levels} onChange={(levels) => leaveOut({ levels })} />
          <Chips label="Topics" options={[...tally(topicOf)].map(([value, n]) => ({ value, text: value, count: n }))} off={without.topics} onChange={(topics) => leaveOut({ topics })} />
          <div className="grid grid-cols-2 gap-4">
            <Field label="Take from">
              <select className={fieldClass} value={settings.from} onChange={(e) => set({ from: e.target.value as TestSettings["from"] })}>
                <option value="all">All questions</option>
                <option value="new">Ones I have not tried</option>
                <option value="missed">Ones I have missed before</option>
              </select>
            </Field>
            <Field label="Order">
              <select className={fieldClass} value={settings.order} onChange={(e) => set({ order: e.target.value as TestSettings["order"] })}>
                <option value="mixed">Mixed</option>
                <option value="topic">One topic at a time</option>
                <option value="easy">Easiest first</option>
              </select>
            </Field>
          </div>
        </>
      )}
      <div className="flex items-center gap-3 border-t border-line pt-4">
        <Button kind="primary" disabled={!pool.length} onClick={start}>Start test</Button>
        <Button aria-expanded={showsMore} onClick={() => setShowsMore(!showsMore)}>{showsMore ? "Fewer settings" : "Types, topics and more"}</Button>
        <span role="status" className="ml-auto text-sm text-muted">{pool.length ? `${count} of ${pool.length} ${pool.length === questions.length ? "questions" : "that match"}` : "No question matches these settings"}</span>
      </div>
    </Card>
  );
}
