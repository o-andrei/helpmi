import { useQuery } from "../app/store";
import { listCourses } from "../db/courses";
import { fieldClass } from "./ui";

type Props = { value: string | null; onChange: (courseId: string | null) => void; label?: string };

/** Pass `label` when there is no visible label around it. */
export function CourseSelect({ value, onChange, label }: Props) {
  const courses = useQuery(listCourses) ?? [];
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
