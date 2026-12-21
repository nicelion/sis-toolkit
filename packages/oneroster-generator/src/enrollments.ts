import { planPrograms } from "./programs.js";
import { assignCourses, populationSizes, usesRequirements } from "./requirements.js";
import { generateMersenne32Randomizer } from "@faker-js/faker";
import type { GeneratorDiagnostic, ResolvedDistrictConfig, Result } from "./config.js";

/** Zero-based student indexes grouped by course, then section. */
export type EnrollmentPlan = number[][][];
type School = ResolvedDistrictConfig["schools"][number];

function shuffle<T>(items: T[], next: () => number) {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [items[i], items[j]] = [items[j]!, items[i]!];
  }
  return items;
}

export function planEnrollments(school: School, seed: number, schoolIndex: number): Result<EnrollmentPlan> {
  const { courses, counts, grades, coursesPerStudent, maxClassSize } = school;
  const policy = school.classSizePolicy ?? "error";
  const limit = maxClassSize ?? Infinity;
  const locked = new Set(school.placementLocks?.map(lock => lock.index));
  const overrides = school.overrides?.students ?? [];
  const byStudent = new Map(overrides.map(o => [o.index, o]));
  const grade = (i: number) => school.population?.studentGrades[i] ?? byStudent.get(i)?.grade ?? grades[i % grades.length]!;
  const programs = school.studentPrograms?.length ? planPrograms(school, schoolIndex, seed, grade) : undefined;
  if (programs && !programs.valid) return programs;
  const pools = new Map(grades.map(g => [g, courses.flatMap((c, i) =>
    c.sections && (!c.grades || c.grades.includes(g)) ? [i] : [])]));
  const eligible = (i: number) => pools.get(grade(i))!;
  const sections = courses.map(c => Array.from({ length: c.sections }, (): number[] => []));
  const members = courses.map(() => new Set<number>());
  const fixed = courses.map(() => 0);
  function fail(code: string, path: string, message: string): Result<never> {
    return { valid: false, diagnostics: [{ severity: "error", code, path: `schools[${schoolIndex}].${path}`, message }] };
  }

  // Explicit schedules take precedence over the default course load. Reserve their seats first.
  for (const [i, { index, enrollments }] of overrides.entries()) {
    if (!enrollments) continue;
    const seen = new Set<number>();
    for (const [j, { courseIndex: c, sectionIndex: s }] of enrollments.entries()) {
      const path = `overrides.students[${i}].enrollments[${j}]`;
      const policyForStudent = programs?.data.students.get(index);
      const id = courses[c]?.settingsId;
      const permitted = id !== undefined && policyForStudent?.require.has(id);
      if ((!eligible(index).includes(c) && !permitted) || (id !== undefined && policyForStudent?.exclude.has(id))) return fail("invalid_course", path + ".courseIndex",
        "Choose a scheduled course offered for the student's grade.");
      if (seen.has(c)) return fail("duplicate_course", path + ".courseIndex", "Choose only one section per course.");
      seen.add(c);
      if (s === undefined) members[c]!.add(index);
      else {
        const section = sections[c]![s];
        if (!section) return fail("invalid_section", path + ".sectionIndex", "Choose an existing section of this course.");
        const size = courses[c]!.classSize;
        if (size && !("target" in size) && section.length >= ("exact" in size ? size.exact : size.max)) {
          return fail("class_capacity", path + ".sectionIndex", "These assignments exceed the section's class size.");
        }
        if (section.length >= limit && policy !== "overfill") {
          if (!locked.has(index) && policy === "skip" && index < counts.students && !usesRequirements(school)) continue;
          return fail("class_capacity", path + ".sectionIndex",
            "The requested section is full. Omit the section index to allow another section.");
        }
        section.push(index);
        fixed[c]!++;
      }
    }
  }

  const load = (c: number) => members[c]!.size + fixed[c]!;
  const random = generateMersenne32Randomizer();
  random.seed([seed, school.settingsId ?? schoolIndex, 1]);
  const next = () => random.next();

  function optionsFor(student: number, visited: Set<number>) {
    const options = eligible(student).filter(c => !members[c]!.has(student) && !visited.has(c));
    return shuffle(options, next).sort((a, b) => load(a) / courses[a]!.sections - load(b) / courses[b]!.sections);
  }

  // Try a free seat first. If necessary, follow a chain of movable students to
  // free one for a student whose grade has fewer options.
  function place(student: number, visited: Set<number>): boolean {
    const options = optionsFor(student, visited);
    for (const c of options) {
      if (load(c) < courses[c]!.sections * limit) {
        members[c]!.add(student);
        return true;
      }
    }
    for (const c of options) {
      if (visited.has(c)) continue;
      visited.add(c);
      for (const other of members[c]!) {
        if (byStudent.get(other)?.enrollments || eligible(other).length === coursesPerStudent) continue;
        if (place(other, visited)) {
          members[c]!.delete(other);
          members[c]!.add(student);
          return true;
        }
      }
    }
    return false;
  }

  const flexible: number[] = [];
  if (usesRequirements(school)) {
    const result = assignCourses(school, schoolIndex, grade, members, items => shuffle(items, next), programs?.data);
    if (!result.valid) return result;
  } else for (let student = 0; student < counts.students; student++) {
    if (byStudent.get(student)?.enrollments) continue;
    const choices = eligible(student);
    if (coursesPerStudent === undefined || coursesPerStudent === choices.length) {
      for (const c of choices) members[c]!.add(student);
      continue;
    }
    if (coursesPerStudent > choices.length) return fail("insufficient_courses", "coursesPerStudent",
      `Grade ${grade(student)} has ${choices.length} eligible scheduled courses. Requested ${coursesPerStudent}.`);
    if (coursesPerStudent) flexible.push(student);
  }

  const warnings: GeneratorDiagnostic[] = [];
  function handleOverflow(c: number): Result<never> | undefined {
    const course = courses[c]!;
    const required = Math.ceil(load(c) / limit);
    if (required <= course.sections) return;
    const expected = load(c);
    const actual = course.sections * limit;
    const missingSeats = expected - actual;
    const diagnostic: GeneratorDiagnostic = {
      severity: policy === "error" ? "error" : "warning", code: "class_capacity", path: `schools[${schoolIndex}].courses[${c}].sections`,
      courseSettingsId: course.settingsId, expected, actual, missingSeats,
      message: `${course.title} needs ${expected} seats but has ${actual}, short by ${missingSeats}.`,
      proposedChanges: [
        { policy: "add-sections", sections: required },
        { policy: "overfill", largestClass: Math.ceil(expected / course.sections) },
        { policy: "skip", unplaced: missingSeats }
      ]
    };
    if (policy === "error" || (programs && policy === "skip")) {
      return { valid: false, diagnostics: [{ ...diagnostic, severity: "error" }] };
    }
    warnings.push({ ...diagnostic, appliedPolicy: policy });
    if (policy === "overfill") return;
    if (policy === "add-sections") {
      course.sections = required;
      return;
    }
    // A full section skips only the excess requests. Prefer explicit schedules.
    random.seed([seed, school.settingsId ?? schoolIndex, 3, courses[c]!.settingsId ?? c]);
    const candidates = shuffle([...members[c]!], next);
    candidates.sort((a, b) => Number(!!byStudent.get(b)?.enrollments) - Number(!!byStudent.get(a)?.enrollments));
    members[c] = new Set(candidates.slice(0, course.sections * limit - fixed[c]!));
  }

  for (const c of courses.keys()) {
    const error = handleOverflow(c);
    if (error) return error;
  }

  // Allocate in rounds so every student gets a turn before anyone starts the next course.
  if (flexible.length && coursesPerStudent) {
    let seats = maxClassSize === undefined ? Infinity : courses.reduce((total, course, c) =>
      total + Math.max(0, course.sections * maxClassSize - load(c)), 0);
    shuffle(flexible, next);
    for (let n = 0; n < coursesPerStudent; n++) {
      for (const student of flexible) {
        if (seats > 0 && place(student, new Set())) {
          seats--;
          continue;
        }
        if (policy === "skip") continue;
        if (policy === "error") return fail("class_capacity", "maxClassSize",
          `Insufficient seats for grade ${grade(student)}. Add sections or raise the class size limit.`);
        const c = optionsFor(student, new Set())[0]!;
        members[c]!.add(student);
        if (policy === "add-sections") {
          courses[c]!.sections++;
          seats += limit - 1;
        }
      }
    }
  }

  for (const [c, course] of courses.entries()) {
    const groups = sections[c]!;
    while (groups.length < course.sections) groups.push([]);
    const size = course.classSize;
    if (size && "min" in size && groups.reduce((n, group) => n + Math.max(0, size.min - group.length), 0) > members[c]!.size) {
      return fail("class_capacity", `courses[${c}].classSize`, `Each section of ${course.title} needs at least ${size.min} students after fixed placements.`);
    }
    if (size && "target" in size && load(c) !== size.target * course.sections) {
      warnings.push({ code: "class_size_target", severity: "warning", path: `schools[${schoolIndex}].courses[${c}].classSize`,
        courseSettingsId: course.settingsId, expected: size.target * course.sections, actual: load(c),
        message: `${course.title} has ${load(c)} students across ${course.sections} sections, targeting ${size.target} per section.` });
    }
    if (!members[c]!.size) continue;
    // Fill the least occupied sections in rounds, respecting pinned seats.
    random.seed([seed, school.settingsId ?? schoolIndex, 2, course.settingsId ?? c]);
    const students = shuffle([...members[c]!], next);
    const ordered = [...groups].sort((a, b) => a.length - b.length);
    let cursor = 0;
    const sizes = populationSizes(school, course.settingsId);
    if (sizes && sizes.reduce((n, count) => n + count, 0) === load(c) && groups.every((group, i) => group.length <= sizes[i]! && sizes[i]! <= limit)) {
      for (const [i, group] of groups.entries()) {
        while (group.length < sizes[i]!) group.push(students[cursor++]!);
      }
    }
    while (cursor < students.length) {
      const level = ordered[0]!.length;
      for (const group of ordered) {
        if (cursor === students.length || group.length > level) break;
        group.push(students[cursor++]!);
      }
    }
    for (const group of groups) group.sort((a, b) => a - b);
  }
  return { valid: true, data: sections, diagnostics: warnings };
}
