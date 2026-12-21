import { generateMersenne32Randomizer } from "@faker-js/faker";
import { deriveStaffing } from "./staffing.js";
import type { ResolvedDistrictConfig, Result } from "./config.js";

type School = ResolvedDistrictConfig["schools"][number];
export type TeachingPlan = (number | undefined)[][];

function subjectKey(subject: string) {
  return subject.replaceAll(",", "").trim().toLowerCase();
}

/** Resolve staffing after enrollment has fixed the final number of sections. */
export function planTeaching(school: School, seed: number, schoolIndex: number, previewOnly: boolean): Result<TeachingPlan> {
  const { courses, counts, maxClassesPerTeacher } = school;
  const policy = school.teacherCapacityPolicy ?? (maxClassesPerTeacher === undefined ? "skip" : "error");
  const limit = maxClassesPerTeacher ?? Infinity;
  const staffed = courses.reduce((n, c) => n + (c.requiresTeacher === false ? 0 : c.sections), 0);
  const required = staffed ? Math.max(1, Math.ceil(staffed / limit)) : 0;
  function fail(code: string, path: string, message: string): Result<never> {
    return { valid: false, diagnostics: [{ severity: "error", code, path: `schools[${schoolIndex}].${path}`, message }] };
  }
  // A specific section takes precedence over a whole-course assignment, regardless of input order.
  const owners = new Map<number, number>();
  const pins = courses.map(() => new Map<number, number>());
  for (const [i, override] of (school.overrides?.teachers ?? []).entries()) {
    const { index } = override;
    for (const [j, request] of (override.assignments ?? []).entries()) {
      const { courseIndex: c, sectionIndex: s } = request;
      const path = `overrides.teachers[${i}].assignments[${j}]`;
      if (!courses[c]?.sections) return fail("invalid_course", path + ".courseIndex", "Choose a scheduled course.");
      if (courses[c]!.requiresTeacher === false) return fail("invalid_course", path, "Choose a course that requires a teacher.");
      if (s !== undefined && s >= courses[c]!.sections) {
        return fail("invalid_section", path + ".sectionIndex", "Choose an existing section of this course.");
      }
      const claims = s === undefined ? owners : pins[c]!;
      const key = s ?? c;
      if (claims.has(key)) return fail("conflicting_assignment", path, "Choose one primary teacher for each course or section.");
      claims.set(key, index);
    }
  }

  if (school.staffing === "derived") {
    return deriveStaffing(school, (c, s) => pins[c]!.get(s) ?? owners.get(c), fail);
  }
  if (policy === "add-teachers") counts.teachers = Math.max(counts.teachers, required);
  if ((policy === "error" || (policy === "overload" && !counts.teachers)) && counts.teachers < required) {
    return fail("teacher_capacity", "counts.teachers",
      `Staffing ${staffed} sections requires at least ${required} teachers. Increase staffing or change the capacity policy.`);
  }

  const fixed = school.overrides?.teachers?.some(t => t.assignments?.length);
  if (previewOnly && !fixed) return { valid: true, data: [], diagnostics: [] };

  const assignments: TeachingPlan = courses.map(c => Array(c.sections).fill(undefined));
  if (!staffed && !fixed) {
    return { valid: true, data: assignments, diagnostics: [] };
  }
  const random = generateMersenne32Randomizer();
  random.seed([seed, school.settingsId ?? schoolIndex, 4]);
  const staff = Array.from({ length: counts.teachers }, (_, index) => ({
    index, rank: random.next(), load: 0, slots: 0, courses: new Set<number>(), subjects: new Set<string>()
  }));
  type Teacher = typeof staff[number];
  for (const { index, subjects } of school.overrides?.teachers ?? []) {
    for (const subject of subjects ?? []) staff[index]!.subjects.add(subjectKey(subject));
  }
  const subjects = courses.map(c => c.subjects.map(subjectKey));
  function assign(teacher: Teacher, course: number, section: number) {
    assignments[course]![section] = teacher.index;
    teacher.load++;
    teacher.courses.add(course);
    for (const subject of subjects[course]!) teacher.subjects.add(subject);
  }

  const open = courses.map(() => [] as number[]);
  // Reserve individual sections before spending the remaining capacity on entire courses.
  for (const specific of [true, false]) {
    for (const [c, course] of courses.entries()) {
      if (course.requiresTeacher === false) continue;
      for (let s = 0; s < course.sections; s++) {
        if (pins[c]!.has(s) !== specific) continue;
        const index = pins[c]!.get(s) ?? owners.get(c);
        if (index === undefined) {
          open[c]!.push(s);
          continue;
        }
        const teacher = staff[index]!;
        if (teacher.load >= limit && policy !== "overload") {
          if (policy === "skip") continue;
          return fail("teacher_capacity", "overrides.teachers",
            `Teacher index ${index} has more fixed sections than the limit of ${limit}. Release an assignment or raise the limit.`);
        }
        assign(teacher, c, s);
      }
    }
  }

  if (previewOnly) return { valid: true, data: [], diagnostics: [] };

  // Divide the remaining load evenly, allowing fixed assignments to exceed the fair share.
  const remaining = open.reduce((sum, sections) => sum + sections.length, 0);
  let total = remaining + staff.reduce((sum, teacher) => sum + teacher.load, 0);
  const requestedSubjects = new Set(subjects.flatMap((keys, c) => open[c]!.length ? keys : []));
  const specialist = (teacher: Teacher) => Number([...teacher.subjects].some(key => requestedSubjects.has(key)));
  staff.sort((a, b) => b.load - a.load || specialist(b) - specialist(a) || a.rank - b.rank);
  for (const [i, teacher] of staff.entries()) {
    const target = Math.ceil(total / (staff.length - i));
    teacher.slots = Math.max(0, Math.min(target, policy === "overload" ? Infinity : limit) - teacher.load);
    total -= teacher.load + teacher.slots;
  }

  // Keep related courses adjacent even when the input alternates subject areas.
  const order = courses.map((_, c) => c).sort((a, b) => {
    const left = subjects[a]![0] ?? "";
    const right = subjects[b]![0] ?? "";
    return left < right ? -1 : left > right ? 1 : open[b]!.length - open[a]!.length;
  });
  for (const c of order) {
    const pending = open[c]!;
    if (!pending.length) continue;
    const affinity = (teacher: Teacher) => teacher.courses.has(c) ? 3
      : subjects[c]!.some(subject => teacher.subjects.has(subject)) ? 2
      : teacher.subjects.size === 0 ? 1 : 0;
    const available = staff.filter(t => t.slots > 0).sort((a, b) =>
      affinity(b) - affinity(a) || b.slots - a.slots || a.rank - b.rank);
    let cursor = 0;
    for (const teacher of available) {
      while (teacher.slots && cursor < pending.length) {
        assign(teacher, c, pending[cursor++]!);
        teacher.slots--;
      }
      if (cursor === pending.length) break;
    }
  }
  return { valid: true, data: assignments, diagnostics: [] };
}
