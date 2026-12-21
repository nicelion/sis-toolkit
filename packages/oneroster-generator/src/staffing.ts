import type { ResolvedDistrictConfig, Result } from "./config.js";
import type { TeachingPlan } from "./teaching.js";

type School = ResolvedDistrictConfig["schools"][number];

export function deriveStaffing(
  school: School,
  fixed: (course: number, section: number) => number | undefined,
  fail: (code: string, path: string, message: string) => Result<never>,
  loads: Map<number, number>,
  qualifications: Map<number, string[]>,
  qualified: (index: number, course: number) => boolean,
): Result<TeachingPlan> {
  const limit = school.teacherCapacityPolicy === "overload" ? Infinity : school.maxClassesPerTeacher ?? Infinity;
  const groups = new Map<string, { teachers: Set<number>; open: [number, number][] }>();
  const assignments: TeachingPlan = school.courses.map(course => Array(course.sections).fill(undefined));
  function assign(index: number, c: number, s: number) {
    assignments[c]![s] = index;
    loads.set(index, (loads.get(index) ?? 0) + 1);
  }

  // Reserve every explicit responsibility before filling a position's remaining sections.
  for (const [c, course] of school.courses.entries()) {
    if (course.requiresTeacher === false) continue;
    const grades = course.grades ?? school.grades;
    const classrooms = course.keepCohorts && (course.instructionalCategory ?? "classroom-core") === "classroom-core"
      ? school.population?.cohorts?.filter(group => grades.includes(group.grade)) : undefined;
    const department = JSON.stringify([course.instructionalCategory, course.subjects[0] ?? course.title]);
    for (let s = 0; s < course.sections; s++) {
      const key = classrooms ? "classroom:" + classrooms[s]!.id : department;
      const group = groups.get(key) ?? { teachers: new Set<number>(), open: [] };
      groups.set(key, group);
      const index = fixed(c, s);
      if (index === undefined) group.open.push([c, s]);
      else {
        if ((loads.get(index) ?? 0) >= limit) {
          return fail("teacher_capacity", "overrides.teachers",
            `Teacher index ${index} exceeds the limit of ${limit} sections. Release an assignment or raise the limit.`);
        }
        group.teachers.add(index);
        assign(index, c, s);
      }
    }
  }

  let next = 0;
  for (const { teachers, open } of groups.values()) {
    const available = [...teachers];
    let cursor = 0;
    for (const [c, s] of open) {
      while (cursor < available.length && loads.get(available[cursor]!)! >= limit) cursor++;
      if (cursor === available.length) {
        while (loads.has(next)) next++;
        const specialist = [...qualifications.keys()].find(i => !loads.has(i) && qualified(i, c));
        available.push(specialist ?? next++);
      }
      assign(available[cursor]!, c, s);
    }
  }
  school.counts.teachers = loads.size;
  return { valid: true, data: assignments, diagnostics: [] };
}
