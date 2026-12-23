import { useEffect, useRef, useState } from "react";
import { likelyPeriod, type Period, readTime, splitClock, toClock } from "../domain/timeEntry";

interface Props {
  label: string;
  /** "15:30", or empty. */
  value: string;
  onChange: (time: string) => void;
  /** An earlier time this one follows, which decides between AM and PM. */
  after?: string;
}

/** A time typed as "3", "330" or "3p". It is PM until told otherwise. */
export function TimeField({ label, value, onChange, after }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [shown, setShown] = useState(() => ({ ...splitClock(value), value, isChosen: value !== "" }));
  // The form around it was reset or filled in.
  if (shown.value !== value) setShown({ ...splitClock(value), value, isChosen: value !== "" });
  const entry = readTime(shown.text);
  const isWrong = shown.text.trim() !== "" && !entry;
  // Keeps the form from saving without a time that was typed wrong.
  useEffect(() => input.current?.setCustomValidity(isWrong ? "Type a time such as 3:30" : ""), [isWrong]);

  const update = (text: string, period: Period, isChosen: boolean) => {
    const read = readTime(text);
    const next = read ? toClock(read, period) : "";
    setShown({ text, period, value: next, isChosen });
    if (next !== value) onChange(next);
  };
  const type = (typed: string) => {
    const letter = /([ap])\.?\s*m?\.?\s*$/i.exec(typed);
    const read = readTime(typed);
    const said = read?.period ?? (letter ? (letter[1].toLowerCase() === "a" ? "AM" : "PM") : null);
    const isChosen = said !== null || (shown.isChosen && typed !== "");
    // The letter moves to the menu beside the text.
    const text = letter ? typed.slice(0, letter.index).trim() : typed.replace(/\s*m$/i, "");
    update(text, said ?? (isChosen || !read ? shown.period : likelyPeriod(read, after)), isChosen);
  };

  return (
    <span className="flex rounded-md border border-line bg-canvas focus-within:border-accent focus-within:outline-2 focus-within:outline-accent/30">
      <input
        ref={input}
        aria-label={label}
        autoComplete="off"
        placeholder="3:30"
        value={shown.text}
        onChange={(e) => type(e.target.value)}
        onBlur={() => entry && setShown({ ...shown, text: splitClock(value).text })}
        className="min-w-0 flex-1 bg-transparent py-2 pl-3 text-[15px] leading-5 text-ink outline-none placeholder:text-muted"
      />
      <select
        aria-label={`${label}: AM or PM`}
        value={shown.period}
        onChange={(e) => update(shown.text, e.target.value as Period, true)}
        className="cursor-pointer rounded-md bg-transparent pr-1 text-[15px] text-ink focus-visible:outline-2 focus-visible:outline-accent"
      >
        <option>AM</option>
        <option>PM</option>
      </select>
    </span>
  );
}
