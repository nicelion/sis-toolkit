import type { GeneratorDiagnostic, ResolvedDistrictConfig } from "./config.js";
import type { EnrollmentPlan } from "./enrollments.js";

type School = ResolvedDistrictConfig["schools"][number];

export function applyCohorts(school: School, sections: EnrollmentPlan, schoolIndex: number,
  diagnostics: GeneratorDiagnostic[]) {
  for (const [c, course] of school.courses.entries()) {
    if (!course.keepCohorts) continue;
    const grades = course.grades ?? school.grades;
    const groups = school.population?.cohorts?.filter(group => grades.includes(group.grade)) ?? [];
    function fail(message: string) {
      diagnostics.push({ severity: "error", code: "invalid_cohort", path: `schools[${schoolIndex}].courses[${c}].keepCohorts`,
        message: course.title + ": " + message });
    }
    if (!grades.every(grade => groups.some(group => group.grade === grade))) {
      fail("Choose a cohort population source for every eligible grade.");
      continue;
    }
    if (groups.length !== course.sections) {
      fail(`Schedule one section per classroom (${groups.length} sections).`);
      continue;
    }
    const rule = course.classSize;
    const limit = school.classSizePolicy === "overfill" ? Infinity : school.maxClassSize ?? Infinity;
    if (groups.some(({ students: { length } }) => length > limit ||
      (rule && "exact" in rule && length !== rule.exact) ||
      (rule && "min" in rule && (length < rule.min || length > rule.max)))) {
      fail("Choose section sizes that accommodate each classroom intact.");
      continue;
    }
    const conflictingPin = school.overrides?.students?.find(({ index, enrollments }) =>
      enrollments?.some(({ courseIndex, sectionIndex }) => courseIndex === c &&
        sectionIndex !== undefined && !groups[sectionIndex]?.students.includes(index)));
    if (conflictingPin) {
      fail(`Student index ${conflictingPin.index} must attend the section assigned to their classroom.`);
      continue;
    }
    const members = new Set(sections[c]!.flat());
    if (groups.some(group => group.students.some(id => !members.has(id)))) {
      fail("Enroll every eligible classroom member in this course.");
      continue;
    }
    sections[c] = groups.map(group => group.students.slice());
  }
}
