import { useState } from "react";
import { messageOf } from "../app/ErrorBoundary";
import { useStore } from "../app/store";
import { useTask } from "../app/useTask";
import type { Material } from "../ai/studySet";
import { addMaterial, deleteMaterial } from "../db/exams";
import { MATERIAL_TYPES } from "../files/extractText";
import { readFile } from "../files/readFile";
import { DropZone } from "./FilePicker";
import { Button, Card, ErrorText, fieldClass, Section } from "./ui";

type Props = { examId: string; bucket: Material["bucket"]; title: string; about: string; items: (Material & { id: string })[] };

export function MaterialBucket({ examId, bucket, title, about, items }: Props) {
  const { db, changed } = useStore();
  const { busy, error, run } = useTask();
  const [progress, setProgress] = useState("");
  const [pasting, setPasting] = useState(false);
  const [text, setText] = useState("");

  const addFiles = (files: File[]) =>
    run(async () => {
      // One bad file should not stop the rest.
      const problems: string[] = [];
      for (const file of files) {
        try {
          await addMaterial(db, examId, { bucket, name: file.name, text: await readFile(file, setProgress) });
          changed();
        } catch (e) {
          problems.push(messageOf(e));
        }
      }
      setProgress("");
      if (problems.length) throw new Error(problems.join(" "));
    });
  const addText = () =>
    run(async () => {
      if (!text.trim()) throw new Error("Paste some text first.");
      const name = text.trim().split("\n")[0].slice(0, 60);
      await addMaterial(db, examId, { bucket, name, text });
      setText("");
      setPasting(false);
      changed();
    });
  const remove = async (id: string) => {
    await deleteMaterial(db, id);
    changed();
  };

  return (
    <Section title={title}>
      <Card className="flex flex-col gap-3 p-[18px]">
        <DropZone label="Add files" multiple accept={MATERIAL_TYPES} disabled={busy} onFiles={addFiles}>
          <span>
            {progress || "Drop files here, or click to upload"}
            <span className="mt-1 block text-[13px] font-normal text-muted">{about}</span>
          </span>
        </DropZone>
        {items.length > 0 && (
          <ul className="divide-y divide-line">
            {items.map((item) => (
              <li key={item.id} className="flex items-center gap-3 py-2">
                <span className="min-w-0 flex-1 truncate text-[15px]">{item.name}</span>
                <span className="text-[13px] text-muted">{item.text.trim().split(/\s+/).length.toLocaleString("en-US")} words</span>
                <button type="button" aria-label={`Remove ${item.name}`} onClick={() => remove(item.id)} className="rounded px-1.5 text-lg leading-6 text-muted hover:text-danger focus-visible:outline-2 focus-visible:outline-accent">
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
        <ErrorText>{error}</ErrorText>
        {pasting ? (
          <>
            <textarea aria-label="Text to add" rows={5} className={fieldClass} value={text} onChange={(e) => setText(e.target.value)} />
            <div className="flex justify-end gap-3">
              <Button onClick={() => setPasting(false)}>Cancel</Button>
              <Button disabled={busy} onClick={addText}>
                Add text
              </Button>
            </div>
          </>
        ) : (
          <Button className="self-start" onClick={() => setPasting(true)}>
            Paste text
          </Button>
        )}
      </Card>
    </Section>
  );
}
