import type { Course } from "./types.js";

export function getCourseFromIndex(
  courses: Readonly<Record<string, Course | undefined>>,
  code: string
): Course | undefined {
  return typeof code === "string" && Object.hasOwn(courses, code) ? courses[code] : undefined;
}
