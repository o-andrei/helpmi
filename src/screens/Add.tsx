import { type FormEvent, useState } from "react";
import { useStore } from "../app/store";
import { useTask } from "../app/useTask";
import { loadAiConfig } from "../ai/client";
import { extractAssignments, parseQuickAdd } from "../ai/extract";
import { AssignmentForm } from "../components/AssignmentForm";
import { EventForm } from "../components/EventForm";
import { DropZone } from "../components/FilePicker";
import { Review } from "../components/Review";
import { Button, Card, ErrorText, Field, fieldClass, PageHeader, Section, Segmented } from "../components/ui";
import { type Course, listCourses } from "../db/courses";
import { splitDueAt } from "../domain/due";
import { MATERIAL_TYPES } from "../files/extractText";
import { readFile } from "../files/readFile";
import { http } from "../http";
import type { SmartItem } from "../ingest/smartInsert";

const TABS = [
  ["quick", "Quick add"],
  ["syllabus", "From syllabus"],
] as const;
const MANUAL = [
  ["assignment", "Assignment"],
  ["event", "Weekly event"],
] as const;

type Found = { items: SmartItem[]; courses: Course[]; batch: number };

/** What the AI found, waiting for review, and the message after saving. */
function useFound(noun: string) {
  const [found, setFound] = useState<Found>();
  const [message, setMessage] = useState("");
  return {
    show: (items: SmartItem[], courses: Course[]) => {
      setFound({ items, courses, batch: Date.now() });
      setMessage(items.length ? "" : `No ${noun}s were found.`);
    },
    view: (
      <>
        {found && (
          <Review
            key={found.batch}
            items={found.items}
            courses={found.courses}
            onAdded={(count, finished) => {
              setMessage(`Added ${count} ${noun}${count === 1 ? "" : "s"}.`);
              if (finished) setFound(undefined);
            }}
          />
        )}
        {message && (
          <p role="status" className="text-sm text-muted">
            {message}
          </p>
        )}
      </>
    ),
  };
}

const codesOf = (courses: Course[]) => courses.map((c) => c.code || c.name);

function QuickAdd() {
  const { db } = useStore();
  const { busy, error, run } = useTask();
  const [line, setLine] = useState("");
  const [manual, setManual] = useState<"assignment" | "event">("assignment");
  const [added, setAdded] = useState("");
  const found = useFound("item");

  const read = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const courses = await listCourses(db);
      found.show(await parseQuickAdd(await loadAiConfig(db), line, codesOf(courses), http), courses);
      setLine("");
    });
  };

  return (
    <>
      <Card className="p-5">
        <form onSubmit={read} className="flex flex-col gap-3">
          <Field label="Describe it">
            <input className={fieldClass} placeholder="BIO 101 lecture MWF 10:15-11:05, Sep 3 to Dec 10" value={line} onChange={(e) => setLine(e.target.value)} />
          </Field>
          <div className="flex items-center justify-end gap-4">
            <ErrorText>{error}</ErrorText>
            <Button type="submit" disabled={busy || !line.trim()}>
              {busy ? "Reading…" : "Read it"}
            </Button>
          </div>
        </form>
      </Card>
      {found.view}
      <Section title="Or add it by hand">
        <Card className="flex flex-col items-start gap-4 p-5">
          <Segmented label="Kind" options={MANUAL} value={manual} onChange={setManual} />
          <div className="w-full">
            {manual === "assignment" ? <AssignmentForm onSaved={(saved) => setAdded(saved.title)} /> : <EventForm onSaved={setAdded} />}
          </div>
          {added && (
            <p role="status" className="text-sm text-muted">
              Added “{added}”.
            </p>
          )}
        </Card>
      </Section>
    </>
  );
}

function FromSyllabus() {
  const { db } = useStore();
  const { busy, error, run } = useTask();
  const [text, setText] = useState("");
  const [progress, setProgress] = useState("");
  const found = useFound("assignment");

  const load = ([file]: File[]) =>
    run(async () => {
      try {
        setText(await readFile(file, setProgress));
      } finally {
        setProgress("");
      }
    });
  const extract = () =>
    run(async () => {
      const courses = await listCourses(db);
      const drafts = await extractAssignments(await loadAiConfig(db), text, codesOf(courses), http);
      found.show(
        drafts.map((draft) => ({
          type: "assignment",
          title: draft.title,
          course: draft.courseHint ?? "",
          weight: draft.weight,
          ...splitDueAt(draft.dueAt),
        })),
        courses,
      );
    });

  return (
    <>
      <Card className="flex flex-col gap-3 p-5">
        <DropZone label="Upload a syllabus" accept={MATERIAL_TYPES} disabled={busy} onFiles={load}>
          {progress || "Drop a syllabus PDF or image, or click to upload"}
        </DropZone>
        <p className="text-sm font-medium text-muted">or paste syllabus text</p>
        <textarea
          aria-label="Syllabus text"
          rows={text ? 10 : 4}
          placeholder="Paste your syllabus schedule here…"
          className={fieldClass}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <div className="flex items-center justify-end gap-4">
          <ErrorText>{error}</ErrorText>
          <Button disabled={busy || !text.trim()} onClick={extract}>
            {busy && !progress ? "Extracting…" : "Extract assignments"}
          </Button>
        </div>
      </Card>
      {found.view}
    </>
  );
}

export function Add() {
  const [tab, setTab] = useState<"quick" | "syllabus">("quick");
  return (
    <>
      <PageHeader title="Add" subtitle="Import assignments or add one by hand" />
      <div className="flex max-w-[760px] flex-col gap-[18px]">
        <div>
          <Segmented label="How to add" options={TABS} value={tab} onChange={setTab} />
        </div>
        {tab === "quick" ? <QuickAdd /> : <FromSyllabus />}
      </div>
    </>
  );
}
