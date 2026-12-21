import type { ResolvedDistrictConfig, Result } from "./config.js";

type School = ResolvedDistrictConfig["schools"][number];

/** A teacher’s responsibility for one section, with optional boundaries within the class terms. */
export interface TeachingAssignment {
  /** Zero-based course position in the resolved school. */
  courseIndex: number;
  /** Zero-based section position in this course. */
  sectionIndex: number;
  /** Zero-based teacher position in this school. */
  teacherIndex: number;
  /** Only lead assignments produce primary teacher enrollments. */
  responsibility: "lead" | "co-teacher" | "support";
  /** Inclusive ISO start date. */
  beginDate?: string;
  /** Exclusive ISO end date. */
  endDate?: string;
}

export function groupAssignments(school: School) {
  const teams = school.courses.map(() => new Map<number, TeachingAssignment[]>());
  for (const assignment of school.teachingAssignments ?? []) {
    const { courseIndex, sectionIndex } = assignment;
    const sections = teams[courseIndex]!;
    if (!sections.has(sectionIndex)) sections.set(sectionIndex, []);
    sections.get(sectionIndex)!.push(assignment);
  }
  return teams;
}

export function resolveTeams(
  school: School, calendar: ResolvedDistrictConfig["calendar"],
  fail: (code: string, path: string, message: string) => Result<never>
) {
  const teams = school.courses.map(() => new Map<number, TeachingAssignment[]>());
  const specific = school.courses.map(() => new Set<number>());
  const extraLoads = new Map<number, number>();
  // Explicit section leads supersede whole-course leads without displacing support staff.
  for (const targeted of [true, false]) {
    for (const [i, teacher] of (school.overrides?.teachers ?? []).entries()) {
      for (const [j, request] of (teacher.assignments ?? []).entries()) {
        const { courseIndex, sectionIndex, beginDate, endDate, responsibility = "lead" } = request;
        if (targeted !== (sectionIndex !== undefined)) continue;
        const path = `overrides.teachers[${i}].assignments[${j}]`;
        const course = school.courses[courseIndex];
        if (!course?.sections || course.requiresTeacher === false) {
          return fail("invalid_course", path + ".courseIndex", "Choose a staffed course.");
        }
        if (sectionIndex !== undefined && sectionIndex >= course.sections) {
          return fail("invalid_section", path + ".sectionIndex", "Choose an existing section of this course.");
        }
        const terms = calendar.terms.filter(term => course.terms?.includes(term.title));
        if ((beginDate && endDate && beginDate >= endDate) ||
            (beginDate && !terms.some(t => t.startDate <= beginDate && beginDate < t.endDate)) ||
            (endDate && !terms.some(t => t.startDate < endDate && endDate <= t.endDate))) {
          return fail("invalid_assignment_dates", path, "Choose an inclusive start and later exclusive end within class terms.");
        }
        const sections = teams[courseIndex]!;
        for (let s = sectionIndex ?? 0; s < (sectionIndex === undefined ? course.sections : sectionIndex + 1); s++) {
          if (responsibility === "lead") {
            if (targeted) specific[courseIndex]!.add(s);
            else if (specific[courseIndex]!.has(s)) continue;
          }
          const team = sections.get(s) ?? [];
          if (team.some(a => (a.teacherIndex === teacher.index || (a.responsibility === "lead" && responsibility === "lead")) &&
            (!beginDate || !a.endDate || beginDate < a.endDate) && (!a.beginDate || !endDate || a.beginDate < endDate))) {
            return fail("conflicting_assignment", path, "Avoid overlapping lead teachers or concurrent responsibilities for one teacher.");
          }
          team.push({ courseIndex, sectionIndex: s, teacherIndex: teacher.index, responsibility, beginDate, endDate });
          sections.set(s, team);
        }
      }
    }
  }
  for (const sections of teams) for (const team of sections.values()) {
    const staff = new Set(team.map(a => a.teacherIndex));
    const lead = team.find(a => a.responsibility === "lead");
    if (lead) staff.delete(lead.teacherIndex);
    for (const index of staff) extraLoads.set(index, (extraLoads.get(index) ?? 0) + 1);
  }
  return { valid: true as const, data: { teams, specific, extraLoads } };
}
