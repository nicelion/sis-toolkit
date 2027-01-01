import type { GeneratorDiagnostic, SchoolConfig } from "./config.js";

export function applyPlacementLocks(plans: SchoolConfig[], diagnostics: GeneratorDiagnostic[]) {
  // Reserve family members first so a lock never displaces a named student.
  plans.forEach((school, i) => {
    if (!school.placementLocks?.length) return;
    const overrides = (school.overrides ??= {});
    const students = (overrides.students ??= []);
    const byIndex = new Map(students.map(student => [student.index, student]));
    const seen = new Set<number>();
    school.placementLocks.forEach(({ index, enrollments }, j) => {
      const student = byIndex.get(index);
      const fixed = student?.enrollments;
      const conflict = fixed && (fixed.length !== enrollments.length || fixed.some(e =>
        !enrollments.some(lock => lock.courseIndex === e.courseIndex &&
          (e.sectionIndex === undefined || e.sectionIndex === lock.sectionIndex))));
      if (seen.has(index) || conflict) {
        diagnostics.push({ severity: "error", code: "invalid_lock", path: `schools[${i}].placementLocks[${j}]`,
          message: "Choose one schedule consistent with the student's explicit enrollments." });
        return;
      }
      seen.add(index);
      if (student) student.enrollments = enrollments;
      else students.push({ index, enrollments });
    });
  });
}
