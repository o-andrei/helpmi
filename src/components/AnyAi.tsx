import { useEffect, useState } from "react";
import { useQuery, useStore } from "../app/store";
import { useTask } from "../app/useTask";
import { copyText } from "../clipboard";
import { listCourses } from "../db/courses";
import { matchCourse } from "../domain/courseMatch";
import { parseTemplate, templatePrompt } from "../ingest/smartInsert";
import { Button, Card, ErrorText, fieldClass } from "./ui";
import { codesOf, useFound } from "./useFound";

/** Works with any AI app and no key: copy a prompt out, paste the answer back. */
export function AnyAi() {
  const { db } = useStore();
  const { error, run } = useTask();
  const { error: copyError, run: runCopy } = useTask();
  const [answer, setAnswer] = useState("");
  const [copied, setCopied] = useState(false);
  const found = useFound("new item");
  const prompt = templatePrompt(codesOf(useQuery(listCourses) ?? []), new Date());

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2500);
    return () => clearTimeout(timer);
  }, [copied]);

  const copy = () =>
    runCopy(async () => {
      try {
        await copyText(prompt);
      } catch {
        throw new Error("Could not copy. Select the prompt text and copy it yourself.");
      }
      setCopied(true);
    });
  const read = () =>
    run(async () => {
      const courses = await listCourses(db);
      const isNew = parseTemplate(answer).filter((item) => item.type !== "course" || !matchCourse(courses, item.course || item.title));
      found.show(isNew, courses);
      setAnswer("");
    });

  return (
    <>
      <Card className="p-5">
        <h2 className="text-[17px] leading-[21px] font-semibold">Use any AI app, no key needed</h2>
        <p className="mt-1.5 text-sm text-muted">
          Paste this prompt into ChatGPT, Gemini or whichever AI you like, and add a photo, file or text with your class info: a syllabus, a schedule or a list of due dates.
          It fills in a template that Helpmi can read.
        </p>
        <div className="mt-4 mb-2 flex items-center justify-between">
          <h3 className="text-sm font-medium text-muted">1. Copy the prompt</h3>
          <Button kind="primary" onClick={copy}>
            {copied ? "Copied" : "Copy prompt"}
          </Button>
        </div>
        {copyError && (
          <div className="mb-2">
            <ErrorText>{copyError}</ErrorText>
          </div>
        )}
        <pre tabIndex={0} aria-label="Prompt" className="max-h-52 overflow-y-auto rounded-[10px] border border-line bg-canvas p-3.5 font-mono text-[13px] leading-5 whitespace-pre-wrap select-text">
          {prompt}
        </pre>
        <h3 className="mt-5 mb-2 text-sm font-medium text-muted">2. Paste the AI's answer</h3>
        <textarea aria-label="The AI's answer" rows={4} placeholder="Paste the whole answer here…" className={fieldClass} value={answer} onChange={(e) => setAnswer(e.target.value)} />
        <div className="mt-3 flex items-center justify-end gap-4">
          <ErrorText>{error}</ErrorText>
          <Button disabled={!answer.trim()} onClick={read}>
            Read answer
          </Button>
        </div>
      </Card>
      {found.view}
    </>
  );
}
