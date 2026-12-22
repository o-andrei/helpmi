import { useState } from "react";
import type { Go } from "../app/routes";
import { useQuery } from "../app/store";
import { AssignmentList } from "../components/AssignmentList";
import { CourseForm } from "../components/CourseForm";
import { Button, Dot, Empty, PageHeader, Section } from "../components/ui";
import { listAssignments } from "../db/assignments";
import { listCourses } from "../db/courses";

export function CourseDetail({ courseId, go }: { courseId: string; go: Go }) {
  const [editing, setEditing] = useState(false);
  const course = useQuery(listCourses)?.find((c) => c.id === courseId);
  const assignments = useQuery((db) => listAssignments(db, { courseId }), courseId);
  if (!course || !assignments) return null;
  const upcoming = assignments.filter((a) => a.status !== "done");
  const done = assignments.filter((a) => a.status === "done").reverse();

  return (
    <>
      <p className="mb-1 flex items-center gap-2 text-sm font-medium text-muted">
        <Dot color={course.color} />
        {course.code || "Course"}
      </p>
      <PageHeader title={course.name}>
        <Button onClick={() => setEditing(true)}>Edit course</Button>
        <Button kind="primary" onClick={() => go({ screen: "add" })}>
          Add assignment
        </Button>
      </PageHeader>
      <div className="flex max-w-[760px] flex-col gap-[18px]">
        <Section title="Upcoming">{upcoming.length ? <AssignmentList items={upcoming} /> : <Empty>All caught up.</Empty>}</Section>
        {done.length > 0 && (
          <Section title="Done">
            <AssignmentList items={done} />
          </Section>
        )}
      </div>
      {editing && <CourseForm course={course} onClose={() => setEditing(false)} onDeleted={() => go({ screen: "courses" })} />}
    </>
  );
}
