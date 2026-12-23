import type { Go } from "../app/routes";
import { useQuery } from "../app/store";
import { useSync } from "../app/sync";
import { AssignmentList } from "../components/AssignmentList";
import { StudyLog, StudyWeek } from "../components/StudyLog";
import { Button, Card, Dot, Empty, ErrorText, PageHeader, Section } from "../components/ui";
import { listAssignments } from "../db/assignments";
import { listCourses } from "../db/courses";
import { type ExamPlan, listPlans } from "../db/reviews";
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

const describe = ({ due, fresh, daysLeft }: ExamPlan) =>
  [
    daysLeft !== null && (daysLeft === 0 ? "Exam today" : daysLeft === 1 ? "Exam tomorrow" : `Exam in ${daysLeft} days`),
    due.length > 0 && `${due.length} to review`,
    fresh.length > 0 && `${fresh.length} new`,
  ]
    .filter(Boolean)
    .join(" · ");

export function Today({ go }: { go: Go }) {
  const now = new Date();
  const courses = useQuery(listCourses);
  const assignments = useQuery(listAssignments);
  const plans = useQuery((db) => listPlans(db, new Date()));
  const settings = useQuery(getSettings);
  const { error } = useSync();
  if (!courses || !assignments || !settings || !plans) return null;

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
        {plans.length > 0 && (
          <Section title="Study today">
            <Card>
              <ul className="divide-y divide-line">
                {plans.map((plan) => (
                  <li key={plan.exam.id} className="flex items-center gap-3 px-5 py-3">
                    <Dot color={courses.find((c) => c.id === plan.exam.courseId)?.color} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] leading-6 font-medium">{plan.exam.name}</span>
                      <span className="block text-[13px] text-muted">{describe(plan)}</span>
                    </span>
                    <Button small aria-label={`Practice ${plan.exam.name}`} onClick={() => go({ screen: "exam", examId: plan.exam.id })}>
                      Practice
                    </Button>
                  </li>
                ))}
              </ul>
            </Card>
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
