import { useState } from "react";
import { useStore } from "../app/store";
import { useTask } from "../app/useTask";
import { deleteAssignment, setStatus } from "../db/assignments";
import type { Db } from "../db/db";
import { deleteEvent, setSkippedDates } from "../db/events";
import { deleteExam } from "../db/exams";
import type { CalendarItem } from "./CalendarItem";
import { Button, Checkbox, Dialog, ErrorText } from "./ui";

const isSeries = (item: CalendarItem) => item.kind === "event" && item.source.startDate !== item.source.endDate;

/** Takes the chosen days out of a repeating event, or all of it when `wholeSeries` is set. */
async function deleteItems(db: Db, items: CalendarItem[], wholeSeries: boolean) {
  const skips = new Map<string, string[]>();
  for (const item of items) {
    if (item.kind === "assignment") await deleteAssignment(db, item.source.id);
    else if (item.kind === "exam") await deleteExam(db, item.source.id);
    else if (wholeSeries || !isSeries(item)) await deleteEvent(db, item.source.id);
    else skips.set(item.source.id, [...(skips.get(item.source.id) ?? item.source.skippedDates), item.date]);
  }
  for (const [id, dates] of skips) await setSkippedDates(db, id, dates);
}

/** What to do with the items chosen on the calendar. */
export function CalendarSelection({ items, onDone }: { items: CalendarItem[]; onDone: () => void }) {
  const { db, changed } = useStore();
  const { busy, error, run } = useTask();
  const [confirming, setConfirming] = useState(false);
  const [wholeSeries, setWholeSeries] = useState(false);
  const assignments = items.filter((item) => item.kind === "assignment");
  const count = `${items.length} item${items.length === 1 ? "" : "s"}`;
  const finish = (action: () => Promise<void>) =>
    run(async () => {
      try {
        await action();
      } finally {
        changed();
      }
      onDone();
    });

  return (
    <div className="flex min-h-10 items-center gap-3 rounded-[10px] bg-accent-soft py-1.5 pr-1.5 pl-4 text-sm">
      <span role="status" className="font-semibold text-accent">
        {items.length} selected
      </span>
      <span className="mr-auto text-muted">Click items, or a day's number for the whole day.</span>
      <ErrorText>{error}</ErrorText>
      {assignments.length > 0 && (
        <Button
          disabled={busy}
          onClick={() =>
            finish(async () => {
              for (const item of assignments) await setStatus(db, item.source.id, "done");
            })
          }
        >
          Mark done
        </Button>
      )}
      <Button kind="danger" disabled={busy || !items.length} onClick={() => setConfirming(true)}>
        Delete
      </Button>
      <Button onClick={onDone}>Cancel</Button>
      {confirming && (
        <Dialog title={`Delete ${count}?`} onClose={() => setConfirming(false)}>
          <ul className="flex max-h-60 flex-col gap-1 overflow-y-auto text-[15px]">
            {items.map((item) => (
              <li key={item.key}>
                {[item.code, item.title].filter(Boolean).join(" ")}
                <span className="text-muted"> · {new Date(`${item.date}T12:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</span>
              </li>
            ))}
          </ul>
          {items.some((item) => item.kind === "exam") && <p className="mt-3 text-sm text-muted">Deleting an exam also deletes its materials and study set.</p>}
          {items.some(isSeries) && (
            <label className="mt-4 flex cursor-pointer items-center gap-2.5 text-[15px]">
              <Checkbox label="Also delete every other day of the repeating events" checked={wholeSeries} onChange={setWholeSeries} />
              Also delete every other day of the repeating events
            </label>
          )}
          <div className="mt-6 flex justify-end gap-3">
            <Button onClick={() => setConfirming(false)}>Keep</Button>
            <Button kind="danger" disabled={busy} onClick={() => finish(() => deleteItems(db, items, wholeSeries))}>
              Delete {count}
            </Button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
