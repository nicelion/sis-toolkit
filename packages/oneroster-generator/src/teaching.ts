import { resolveTeams } from "./responsibilities.js";
import { generateMersenne32Randomizer } from "@faker-js/faker";
import { deriveStaffing } from "./staffing.js";
import type { ResolvedDistrictConfig, Result } from "./config.js";

type School = ResolvedDistrictConfig["schools"][number];
/** Lead teacher indexes by course and section. */
export type TeachingPlan = (number | undefined)[][];

function subjectKey(subject: string) {
  return subject.replaceAll(",", "").trim().toLowerCase();
}

/** Resolve staffing after enrollment has fixed the final number of sections. */
export function planTeaching(school: School, seed: number, schoolIndex: number, previewOnly: boolean, calendar: ResolvedDistrictConfig["calendar"]): Result<TeachingPlan> {
  const { courses, counts, maxClassesPerTeacher } = school;
  const qualifications = new Map(school.overrides?.teachers?.filter(t => t.qualifications)
    .map(t => [t.index, t.qualifications!.map(subjectKey)]));
  const match = school.qualificationPolicy !== "unrestricted" && qualifications.size > 0;
  const qualified = (index: number, c: number) => {
    const keys = qualifications.get(index);
    return !keys || courses[c]!.subjects.some(subject => keys.includes(subjectKey(subject)));
  };
  const resolved = resolveTeams(school, calendar, fail);
  if (!resolved.valid) return resolved;
  const { teams, specific, extraLoads } = resolved.data;
  const detailed = qualifications.size > 0 || school.qualificationPolicy || school.overrides?.teachers?.some(t =>
    t.assignments?.some(a => a.beginDate || a.endDate || a.responsibility));
  if (detailed) previewOnly = false;
  function review(data: TeachingPlan): Result<TeachingPlan> {
    const diagnostics: Result<TeachingPlan>["diagnostics"] = [];
    if (!detailed) return { valid: true, data, diagnostics };
    school.teachingAssignments = [];
    for (const [c, sections] of data.entries()) {
      for (const [s, index] of sections.entries()) {
        const team = teams[c]!.get(s) ?? [];
        if (index !== undefined && !team.some(a => a.responsibility === "lead")) {
          team.unshift({ courseIndex: c, sectionIndex: s, teacherIndex: index, responsibility: "lead" });
        }
        for (const assignment of team) {
          school.teachingAssignments.push(assignment);
          if (!match || qualified(assignment.teacherIndex, c)) continue;
          const path = `courses[${c}]`;
          const message = `Teacher ${assignment.teacherIndex} lacks qualifications for ${courses[c]!.title} section ${s + 1}. Assign a qualified teacher or revise qualifications.`;
          if (school.qualificationPolicy === "strict") return fail("unqualified_teacher", path, message);
          diagnostics.push({ severity: "warning", code: "unqualified_teacher", path: `schools[${schoolIndex}].${path}`, message });
        }
      }
    }
    return { valid: true, data, diagnostics };
  }
  const policy = school.teacherCapacityPolicy ?? (maxClassesPerTeacher === undefined ? "skip" : "error");
  const limit = maxClassesPerTeacher ?? Infinity;
  const staffed = courses.reduce((n, c) => n + (c.requiresTeacher === false ? 0 : c.sections), 0);
  const duties = staffed + [...extraLoads.values()].reduce((sum, n) => sum + n, 0);
  const required = staffed ? Math.max(1, Math.ceil(duties / limit)) : 0;
  function fail(code: string, path: string, message: string): Result<never> {
    return { valid: false, diagnostics: [{ severity: "error", code, path: `schools[${schoolIndex}].${path}`, message }] };
  }
  const lead = (c: number, s: number) => teams[c]!.get(s)?.find(a => a.responsibility === "lead")?.teacherIndex;
  if (policy !== "overload" && [...extraLoads.values()].some(n => n > limit)) {
    return fail("teacher_capacity", "overrides.teachers", "Release a fixed assignment or raise the section limit.");
  }
  if (school.staffing === "derived") {
    const result = deriveStaffing(school, lead, fail, extraLoads, match ? qualifications : new Map(), qualified);
    return result.valid ? review(result.data) : result;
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
    index, rank: random.next(), load: extraLoads.get(index) ?? 0, slots: 0, courses: new Set<number>(), subjects: new Set<string>()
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
  for (const targeted of [true, false]) {
    for (const [c, course] of courses.entries()) {
      if (course.requiresTeacher === false) continue;
      for (let s = 0; s < course.sections; s++) {
        if (specific[c]!.has(s) !== targeted) continue;
        const index = lead(c, s);
        if (index === undefined) {
          open[c]!.push(s);
          continue;
        }
        const teacher = staff[index]!;
        if (teacher.load >= limit && policy !== "overload") {
          if (policy === "skip" && !detailed) continue;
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
    if (match || extraLoads.size) {
      for (const s of pending) {
        const candidate = staff.filter(t => (t.load < limit || policy === "overload") &&
          !teams[c]!.get(s)?.some(a => a.teacherIndex === t.index)).sort((a, b) =>
          (match ? Number(qualified(b.index, c)) - Number(qualified(a.index, c)) : 0) ||
          a.load - b.load || affinity(b) - affinity(a) || a.rank - b.rank)[0];
        if (candidate) assign(candidate, c, s);
        else if (policy !== "skip") return fail("teacher_capacity", "counts.teachers", "Provide a free lead teacher.");
      }
      continue;
    }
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
  return review(assignments);
}
