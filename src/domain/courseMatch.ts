import type { Course } from "../db/courses";

/** "bio101" and "BIO-101" both become "BIO 101". */
const normalize = (text: string) =>
  text
    .toUpperCase()
    .replace(/([A-Z])(\d)/g, "$1 $2")
    .replace(/[^A-Z0-9]+/g, " ")
    .trim();

/** Finds the course a text such as "BIO 101 A Term 1" refers to, by code or exact name. */
export function matchCourse<C extends Pick<Course, "name" | "code">>(courses: C[], hint: string | null): C | undefined {
  if (!hint) return undefined;
  const wanted = normalize(hint);
  return courses.find((course) => {
    const code = normalize(course.code);
    return (code && `${wanted} `.startsWith(`${code} `)) || normalize(course.name) === wanted;
  });
}
