import type { Go } from "../app/routes";
import { useQuery } from "../app/store";
import { AssignmentList } from "../components/AssignmentList";
import { Button, Empty, PageHeader, Section } from "../components/ui";
import { listAssignments } from "../db/assignments";
import { listCourses } from "../db/courses";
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
  if (!courses || !assignments) return null;

  const open = assignments.filter((a) => a.status !== "done");
  const groups = GROUPS.map(([bucket, title]) => ({ title, items: open.filter((a) => bucketFor(a.dueAt, now) === bucket) }));

  return (
    <>
      <PageHeader title={greeting(now.getHours())} subtitle={now.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })} />
      <div className="flex max-w-[968px] flex-col gap-6">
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
    </>
  );
}
