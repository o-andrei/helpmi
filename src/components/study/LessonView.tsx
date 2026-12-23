import { useMemo, useState } from "react";
import { calc, makeEnv, type Value, withScope } from "../../study/expr";
import type { Lesson } from "../../study/types";
import { Button, Card } from "../ui";
import { Blocks } from "./Blocks";
import { Rich } from "./Rich";

/** A lesson as a live page: changing a variable works out every formula again and redraws what uses them. */
export function LessonView({ lesson, onClose }: { lesson: Lesson; onClose: () => void }) {
  const start = useMemo(() => new Map(lesson.variables.map((v) => [v.id, v.value])), [lesson]);
  const [values, setValues] = useState(start);
  const [section, setSection] = useState(0);
  // The names never change, so each formula is compiled once.
  const base = useMemo(() => makeEnv(new Map([...lesson.variables, ...lesson.formulas].map(({ id }) => [id, 0]))), [lesson]);
  const env = useMemo(() => {
    const scope = new Map<string, Value>(values);
    for (const { id, formula } of lesson.formulas) scope.set(id, calc(withScope(base, scope), formula));
    return withScope(base, scope);
  }, [base, lesson, values]);
  const set = (changes: Record<string, number>) => setValues((old) => new Map([...old, ...Object.entries(changes)]));
  const current = lesson.sections[section];
  const go = (to: number) => {
    setSection(to);
    document.querySelector("main")?.scrollTo?.({ top: 0 });
  };

  return (
    <Card>
      <header className="flex items-start justify-between gap-6 border-b border-line px-6 py-5">
        <div>
          <h2 className="text-xl leading-7 font-semibold"><Rich text={lesson.title} /></h2>
          {lesson.summary && <p className="mt-1 text-[15px] text-muted"><Rich text={lesson.summary} /></p>}
        </div>
        <span className="flex shrink-0 gap-2">
          {lesson.variables.length > 0 && <Button onClick={() => setValues(start)}>Reset values</Button>}
          <Button onClick={onClose}>All lessons</Button>
        </span>
      </header>
      <div className="grid grid-cols-[200px_minmax(0,1fr)]">
        <nav aria-label="Lesson parts" className="border-r border-line p-3">
          <ol className="sticky top-3 flex flex-col gap-0.5">
            {lesson.sections.map((s, i) => (
              <li key={i}>
                <button type="button" aria-current={i === section ? "step" : undefined} onClick={() => go(i)} className="flex w-full gap-2 rounded-md px-3 py-2 text-left text-sm leading-5 text-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-accent aria-[current=step]:bg-accent-soft aria-[current=step]:font-medium aria-[current=step]:text-accent">
                  <span>{i + 1}</span>
                  <span><Rich text={s.title} /></span>
                </button>
              </li>
            ))}
          </ol>
        </nav>
        <section key={section} aria-label={current.title} className="flex min-w-0 flex-col gap-6 p-6">
          <h3 className="text-[17px] leading-6 font-semibold"><Rich text={current.title} /></h3>
          <Blocks blocks={current.blocks} live={{ env, variables: lesson.variables, set }} />
          <div className="flex justify-between border-t border-line pt-4">
            <Button disabled={section === 0} onClick={() => go(section - 1)}>Previous part</Button>
            {section < lesson.sections.length - 1 ? <Button kind="primary" onClick={() => go(section + 1)}>Next part</Button> : <Button kind="primary" onClick={onClose}>Finish</Button>}
          </div>
        </section>
      </div>
    </Card>
  );
}
