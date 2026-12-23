import { useQuery } from "../app/store";
import { type Course, listCourses } from "../db/courses";
import { fieldClass } from "./ui";

type Choice = Pick<Course, "id" | "name" | "code">;
type Props = { value: string | null; onChange: (courseId: string | null) => void; label?: string; extra?: Choice[] };

/** Pass `label` when there is no visible label around it, and `extra` for courses that are not saved yet. */
export function CourseSelect({ value, onChange, label, extra = [] }: Props) {
  const courses: Choice[] = [...(useQuery(listCourses) ?? []), ...extra];
  return (
    <select aria-label={label} className={fieldClass} value={value ?? ""} onChange={(e) => onChange(e.target.value || null)}>
      <option value="">No course</option>
      {courses.map((course) => (
        <option key={course.id} value={course.id}>
          {course.code || course.name}
        </option>
      ))}
    </select>
  );
}
