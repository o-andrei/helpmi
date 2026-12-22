import { useState } from "react";
import type { Go } from "../app/routes";
import { useQuery } from "../app/store";
import { CourseForm } from "../components/CourseForm";
import { Button, Dot, Empty, PageHeader } from "../components/ui";
import { listAssignments } from "../db/assignments";
import { listCourses } from "../db/courses";

function ProgressRing({ part }: { part: number }) {
  const length = 2 * Math.PI * 19;
  return (
    <svg aria-hidden="true" width="44" height="44" viewBox="0 0 44 44" fill="none" strokeWidth="6" className="-rotate-90">
      <circle cx="22" cy="22" r="19" className="stroke-line" />
      <circle cx="22" cy="22" r="19" className="stroke-accent" strokeDasharray={`${part * length} ${length}`} />
    </svg>
  );
}

export function Courses({ go }: { go: Go }) {
  const [adding, setAdding] = useState(false);
  const courses = useQuery(listCourses);
  const assignments = useQuery(listAssignments);
  if (!courses || !assignments) return null;
  const terms = [...new Set(courses.map((c) => c.term).filter(Boolean))];

  return (
    <>
      <PageHeader title="Courses" subtitle={terms.join(", ")}>
        <Button kind="primary" onClick={() => setAdding(true)}>
          New course
        </Button>
      </PageHeader>
      {courses.length === 0 && <Empty>Add your first course to group its assignments, exams and study time.</Empty>}
      <div className="grid max-w-[760px] grid-cols-2 gap-4">
        {courses.map((course) => {
          const own = assignments.filter((a) => a.courseId === course.id);
          const done = own.filter((a) => a.status === "done").length;
          return (
            <button
              key={course.id}
              type="button"
              onClick={() => go({ screen: "course", courseId: course.id })}
              className="rounded-[14px] border border-line bg-surface p-[18px] text-left hover:border-accent focus-visible:outline-2 focus-visible:outline-accent"
            >
              <span className="flex items-center gap-2 text-sm font-medium text-muted">
                <Dot color={course.color} size={10} />
                {course.code}
              </span>
              <span className="mt-3 block truncate text-[17px] leading-[22px] font-semibold">{course.name}</span>
              <span className="mt-3 flex items-center gap-3 text-sm text-muted">
                <ProgressRing part={own.length ? done / own.length : 0} />
                {own.length ? `${done} of ${own.length} done` : "No assignments yet"}
              </span>
            </button>
          );
        })}
      </div>
      {adding && <CourseForm term={terms[0]} onClose={() => setAdding(false)} />}
    </>
  );
}
