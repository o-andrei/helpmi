import { useState } from "react";
import { useQuery, useStore } from "../app/store";
import { useTask } from "../app/useTask";
import { listCourses } from "../db/courses";
import { parseTemplate, templatePrompt } from "../ingest/smartInsert";
import { CopyButton } from "./study/AskAi";
import { Button, Card, ErrorText, fieldClass } from "./ui";
import { codesOf, useFound } from "./useFound";

/** Works with any AI app and no key: copy a prompt out, paste the answer back. */
export function AnyAi() {
  const { db } = useStore();
  const { error, run } = useTask();
  const [answer, setAnswer] = useState("");
  const found = useFound();
  const prompt = templatePrompt(codesOf(useQuery(listCourses) ?? []), new Date());

  const read = () =>
    run(async () => {
      found.show(parseTemplate(answer), await listCourses(db));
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
        <div className="mt-4 flex items-start gap-3">
          <CopyButton kind="primary" text={() => prompt}>
            Copy prompt
          </CopyButton>
          <textarea aria-label="The AI's answer" rows={1} placeholder="Paste its answer" className={`${fieldClass} min-w-0 flex-1 resize-none`} value={answer} onChange={(e) => setAnswer(e.target.value)} />
          <Button className="shrink-0" disabled={!answer.trim()} onClick={read}>
            Read answer
          </Button>
        </div>
        {error && (
          <div className="mt-3">
            <ErrorText>{error}</ErrorText>
          </div>
        )}
      </Card>
      {found.view}
    </>
  );
}
