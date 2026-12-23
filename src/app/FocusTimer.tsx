import { type FormEvent, useEffect, useState } from "react";
import { CourseSelect } from "../components/CourseSelect";
import { Button, Dialog, ErrorText, Field, fieldClass } from "../components/ui";
import { logSession } from "../db/sessions";
import { toLocalDate } from "../domain/due";
import { useStore } from "./store";
import { useTask } from "./useTask";

const LENGTHS = [15, 25, 45, 60, 90];
const KEY = "focus-timer";

interface Timer {
  minutes: number;
  /** When it ends. Null while paused. */
  endsAt: number | null;
  /** Milliseconds left at the last pause. */
  left: number;
}
function saved(): Timer | null {
  try {
    const timer = JSON.parse(localStorage.getItem(KEY) ?? "null") as Timer | null;
    return timer && timer.minutes > 0 && Number.isFinite(timer.left) ? timer : null;
  } catch {
    return null;
  }
}

function chime() {
  if (typeof AudioContext === "undefined") return;
  const audio = new AudioContext();
  const tone = audio.createOscillator();
  const volume = audio.createGain();
  volume.gain.setValueAtTime(0.15, audio.currentTime);
  volume.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 1.2);
  tone.frequency.value = 660;
  tone.connect(volume).connect(audio.destination);
  tone.start();
  tone.stop(audio.currentTime + 1.2);
  tone.onended = () => void audio.close();
}

function LogDialog({ minutes, onLogged, onClose }: { minutes: number; onLogged: () => void; onClose: () => void }) {
  const { db, changed } = useStore();
  const { busy, error, run } = useTask();
  const [form, setForm] = useState({ practiced: "", courseId: null as string | null, minutes: String(minutes) });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      await logSession(db, { date: toLocalDate(new Date()), courseId: form.courseId, minutes: Number(form.minutes), learned: "", practiced: form.practiced });
      changed();
      onLogged();
    });
  };
  return (
    <Dialog title="Log focus time" onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Field label="What did you work on?">
          <input className={fieldClass} value={form.practiced} onChange={(e) => setForm({ ...form, practiced: e.target.value })} />
        </Field>
        <div className="flex gap-4">
          <Field label="Course">
            <CourseSelect value={form.courseId} onChange={(courseId) => setForm({ ...form, courseId })} />
          </Field>
          <Field label="Minutes">
            <input type="number" min="0" className={fieldClass} value={form.minutes} onChange={(e) => setForm({ ...form, minutes: e.target.value })} />
          </Field>
        </div>
        <ErrorText>{error}</ErrorText>
        <div className="flex justify-end gap-3">
          <Button onClick={onClose}>Not yet</Button>
          <Button kind="primary" type="submit" disabled={busy}>Add to study log</Button>
        </div>
      </form>
    </Dialog>
  );
}

/** Lives in the sidebar, so it runs on whichever screen is open. It also survives a restart. */
export function FocusTimer() {
  const [timer, setTimer] = useState(saved);
  const [length, setLength] = useState(25);
  const [now, setNow] = useState(() => Date.now());
  const [isLogging, setIsLogging] = useState(false);
  const isRunning = timer?.endsAt != null;
  const left = !timer ? 0 : timer.endsAt === null ? timer.left : Math.max(0, timer.endsAt - now);
  const isOver = timer !== null && left === 0;

  useEffect(() => {
    if (timer) localStorage.setItem(KEY, JSON.stringify(timer));
    else localStorage.removeItem(KEY);
  }, [timer]);
  useEffect(() => {
    if (!isRunning) return;
    const interval = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(interval);
  }, [isRunning]);
  useEffect(() => {
    if (!isRunning || !isOver) return;
    chime();
    setTimer((t) => t && { ...t, endsAt: null, left: 0 });
  }, [isRunning, isOver]);

  const run = (minutes: number, ms: number) => {
    setNow(Date.now());
    setTimer({ minutes, endsAt: Date.now() + ms, left: ms });
  };
  const pause = () => timer && setTimer({ ...timer, endsAt: null, left: Math.max(0, (timer.endsAt ?? 0) - Date.now()) });
  const seconds = Math.ceil(left / 1000);
  const spent = timer ? Math.max(1, Math.round((timer.minutes * 60_000 - left) / 60_000)) : 0;

  return (
    <section aria-label="Focus timer" className="border-t border-line px-3 pt-4 pb-4">
      {!timer ? (
        <div className="flex items-center gap-2">
          <select aria-label="Focus length" className="h-8 min-w-0 flex-1 rounded-md border border-line bg-canvas px-2 text-sm focus-visible:outline-2 focus-visible:outline-accent" value={length} onChange={(e) => setLength(Number(e.target.value))}>
            {LENGTHS.map((m) => <option key={m} value={m}>{m} min</option>)}
          </select>
          <Button small onClick={() => run(length, length * 60_000)}>Focus</Button>
        </div>
      ) : (
        <>
          <p role="timer" className="text-xl leading-7 font-semibold">{isOver ? `${timer.minutes} min done` : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {!isOver && <Button small onClick={() => (isRunning ? pause() : run(timer.minutes, timer.left))}>{isRunning ? "Pause" : "Resume"}</Button>}
            <Button
              small
              kind={isOver ? "primary" : "secondary"}
              onClick={() => {
                if (isRunning) pause();
                setIsLogging(true);
              }}
            >
              {isOver ? "Log it" : "Finish"}
            </Button>
            <Button small onClick={() => setTimer(null)}>Discard</Button>
          </div>
        </>
      )}
      {isLogging && (
        <LogDialog
          minutes={spent}
          onClose={() => setIsLogging(false)}
          onLogged={() => {
            setIsLogging(false);
            setTimer(null);
          }}
        />
      )}
    </section>
  );
}
