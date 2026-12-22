import type { Go } from "../app/routes";
import { useQuery } from "../app/store";
import { useSync } from "../app/sync";
import { AssignmentList } from "../components/AssignmentList";
import { StudyLog, StudyWeek } from "../components/StudyLog";
import { Button, Empty, ErrorText, PageHeader, Section } from "../components/ui";
import { listAssignments } from "../db/assignments";
import { listCourses } from "../db/courses";
import { getSettings } from "../db/settings";
import { type Bucket, bucketFor } from "../domain/due";

const GROUPS: [Bucket, string][] = [
  ["overdue", "Overdue"],
  ["today", "Due today"],
  ["thisWeek", "Due this week"],
];

function greeting(hour: number) {
  if (hour < 12) return "Good morning";
  return hour < 18 ? "Good afternoon" : "Good evening";
}

export function Today({ go }: { go: Go }) {
  const now = new Date();
  const courses = useQuery(listCourses);
  const assignments = useQuery(listAssignments);
  const settings = useQuery(getSettings);
  const { error } = useSync();
  if (!courses || !assignments || !settings) return null;

  const open = assignments.filter((a) => a.status !== "done");
  const groups = GROUPS.map(([bucket, title]) => ({ title, items: open.filter((a) => bucketFor(a.dueAt, now) === bucket) }));

  return (
    <>
      <PageHeader
        title={greeting(now.getHours()) + (settings.name ? `, ${settings.name}` : "")}
        subtitle={now.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}
      />
      {error && (
        <div className="mb-5">
          <ErrorText>Canvas did not sync. {error}</ErrorText>
        </div>
      )}
      <div className="grid max-w-[1200px] grid-cols-[minmax(0,1fr)_328px] items-start gap-5">
        <div className="flex flex-col gap-6">
        {groups.map(({ title, items }) =>
          items.length > 0 ? (
            <Section key={title} title={title}>
              <AssignmentList items={items} courses={courses} />
            </Section>
          ) : null,
        )}
        {groups.every((g) => g.items.length === 0) && (
          <Section title="Due this week">
            <Empty>
              <p className="mb-4">Nothing due through Monday morning.</p>
              <Button onClick={() => go({ screen: "add" })}>Add an assignment</Button>
            </Empty>
          </Section>
        )}
        </div>
        <div className="flex flex-col gap-6">
          <StudyLog />
          <StudyWeek />
        </div>
      </div>
    </>
  );
}
