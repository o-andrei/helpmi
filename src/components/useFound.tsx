import { useState } from "react";
import type { Course } from "../db/courses";
import { type SmartItem, withNewCourses } from "../ingest/smartInsert";
import { Review } from "./Review";

export const codesOf = (courses: Course[]) => courses.map((c) => c.code || c.name);

type Found = { items: SmartItem[]; courses: Course[]; batch: number };

/** What an AI found, waiting for review, and the message after saving. */
export function useFound() {
  const [found, setFound] = useState<Found>();
  const [message, setMessage] = useState("");
  return {
    show: (read: SmartItem[], courses: Course[]) => {
      const items = withNewCourses(read, courses);
      setFound({ items, courses, batch: Date.now() });
      setMessage(items.length ? "" : "No new items were found.");
    },
    view: (
      <>
        {found && (
          <Review
            key={found.batch}
            items={found.items}
            courses={found.courses}
            onAdded={(count, finished) => {
              setMessage(`Added ${count} item${count === 1 ? "" : "s"}.`);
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
