import type { GeneratorDiagnostic, ResolvedDistrictConfig } from "./config.js";
import type { EnrollmentPlan } from "./enrollments.js";

type School = ResolvedDistrictConfig["schools"][number];

export function applyCohorts(school: School, sections: EnrollmentPlan, schoolIndex: number,
  diagnostics: GeneratorDiagnostic[]) {
  for (const [c, course] of school.courses.entries()) {
    if (!course.keepCohorts && !course.cohortSeats) continue;
    const grades = course.grades ?? school.grades;
    const groups = school.population?.cohorts?.filter(group => grades.includes(group.grade)) ?? [];
    const field = course.cohortSeats ? "cohortSeats" : "keepCohorts";
    function fail(message: string) {
      diagnostics.push({ severity: "error", code: "invalid_cohort", path: `schools[${schoolIndex}].courses[${c}].${field}`,
        message: course.title + ": " + message });
    }
    if (!grades.every(grade => groups.some(group => group.grade === grade))) {
      fail("Choose a cohort population source for every eligible grade.");
      continue;
    }
    if (course.keepCohorts && course.cohortSeats) {
      fail("Choose either keepCohorts or cohortSeats.");
      continue;
    }
    const seats = course.cohortSeats ?? groups.map(group => ({ [group.id]: group.students.length }));
    if (seats.length !== course.sections) {
      fail(`Schedule ${seats.length} sections to match the cohort plan.`);
      continue;
    }
    const pins = new Map<number, number>();
    for (const { index, enrollments } of school.overrides?.students ?? []) {
      const section = enrollments?.find(e => e.courseIndex === c)?.sectionIndex;
      if (section !== undefined) pins.set(index, section);
    }
    const available = new Map<string, number[]>();
    const quotas = seats.map(section => new Map(Object.entries(section)));
    const assignments = seats.map((): number[] => []);
    // Reserve pins before dividing the remaining students among sections.
    for (const group of groups) {
      const pool: number[] = [];
      for (const student of group.students) {
        const section = pins.get(student);
        if (section === undefined) {
          pool.push(student);
          continue;
        }
        const quota = quotas[section]!;
        quota.set(group.id, (quota.get(group.id) ?? 0) - 1);
        assignments[section]!.push(student);
      }
      available.set(group.id, pool.reverse());
    }
    for (const [i, quota] of quotas.entries()) {
      for (const [id, count] of quota) {
        const pool = available.get(id);
        if (!pool || count < 0 || count > pool.length) {
          fail(`Check cohort ${id} and pinned seats for section ${i + 1}.`);
          return;
        }
        for (let j = 0; j < count; j++) assignments[i]!.push(pool.pop()!);
      }
      assignments[i]!.sort((a,b) => a - b);
    }
    if ([...available.values()].some(pool => pool.length)) {
      fail("Allocate a seat for every eligible classroom member.");
      continue;
    }
    // Visiting students have a pinned seat but no host classroom.
    for (const [student, section] of pins) {
      if (student >= school.counts.students) assignments[section]!.push(student);
    }
    const rule = course.classSize;
    const limit = school.classSizePolicy === "overfill" ? Infinity : school.maxClassSize ?? Infinity;
    if (assignments.some(({ length }) => length > limit ||
      (rule && "exact" in rule && length !== rule.exact) ||
      (rule && "min" in rule && (length < rule.min || length > rule.max)))) {
      fail("Choose section sizes that accommodate the assigned students.");
      continue;
    }
    const members = new Set(sections[c]!.flat());
    if (groups.some(group => group.students.some(id => !members.has(id)))) {
      fail("Enroll every eligible classroom member in this course.");
      continue;
    }
    sections[c] = assignments;
  }
}
