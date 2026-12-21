import { SeatFlow } from "./seat-flow.js";
import { z } from "zod";
import type { ResolvedDistrictConfig, Result } from "./config.js";

const group = z.strictObject({
  /** Grade whose students follow this rule. */
  grade: z.string().min(1),
  /** Distinct scheduled offerings eligible for this grade. */
  courseSettingsIds: z.array(z.int().nonnegative()).min(1)
});
export const enrollmentRequirements = z.array(z.union([
  group.extend({ kind: z.enum(["required", "optional", "choose-one"]) }),
  group.extend({ kind: z.literal("choose-several"), count: z.int().positive() })
]));

type School = ResolvedDistrictConfig["schools"][number];
export function usesRequirements(school: School) {
  return !!school.courseLoads || !!school.enrollmentRequirements || school.courses.some(c => c.countsTowardLoad === false || c.gradeAllocations || c.gradeWeights || c.classSize);
}

function preference(course: School["courses"][number], grades: string[], grade: string, seats: number) {
  const eligible = course.grades ?? grades;
  const weight = (g: string) => course.gradeWeights?.[g] ?? 1;
  const sum = eligible.reduce((n,g) => n + weight(g), 0);
  return Math.round(seats * (sum ? weight(grade) / sum : 1 / eligible.length));
}

export function assignCourses(school: School, schoolIndex: number, gradeOf: (i: number) => string,
  members: Set<number>[], shuffle: (students: number[]) => number[], relaxCapacity = false): Result<void> {
  const { courses, grades, enrollmentRequirements: rules = [] } = school;
  function fail(message: string): Result<never> {
    return { valid: false, diagnostics: [{ severity: "error", code: "invalid_requirement",
      path: `schools[${schoolIndex}].enrollmentRequirements`, message }] };
  }
  function loadError(grade: string, message: string): Result<never> {
    return { valid: false, diagnostics: [{ severity: "error", code: "invalid_course_load",
      path: `schools[${schoolIndex}].courseLoads.${grade}`, message: `Grade ${grade}: ${message}` }] };
  }
  for (const [grade, { min, target, max }] of Object.entries(school.courseLoads ?? {})) {
    if (!grades.includes(grade)) return loadError(grade, "Choose a grade offered at this school.");
    if (min > target || target > max) return loadError(grade, "Set the target between the minimum and maximum.");
  }
  const flow = new SeatFlow();
  const root = flow.node();
  const byGrade = new Map(grades.map(g => [g, [] as number[]]));
  const explicit = new Map(school.overrides?.students?.filter(o => o.enrollments).map(o => [o.index, o.enrollments!]));
  for (let i = 0; i < school.counts.students; i++) byGrade.get(gradeOf(i))!.push(i);
  const visitors = [...explicit.keys()].filter(i => i >= school.counts.students);
  if (rules.some(rule => !byGrade.has(rule.grade))) return fail("Choose a grade offered at this school.");

  const limits = courses.map(course => {
    const size = course.classSize;
    const allocated = course.gradeAllocations && Object.values(course.gradeAllocations).reduce((n,x) => n+x, 0);
    const exact = size && "exact" in size ? size.exact * course.sections : undefined;
    const target = size && "target" in size ? size.target * course.sections : undefined;
    const min = size && "min" in size ? size.min * course.sections : 0;
    const max = size && "max" in size ? size.max * course.sections : Infinity;
    const capacity = (relaxCapacity && !size && !course.gradeAllocations && !course.cohortSeats) || school.classSizePolicy === "overfill" || !school.maxClassSize ? Infinity : school.maxClassSize * course.sections;
    const requested = exact ?? allocated ?? target ?? min;
    const node = flow.node();
    flow.connect(node, root, Math.max(min, exact ?? allocated ?? target ?? 0),
      Math.min(max, capacity, exact ?? school.counts.students + visitors.length));
    return { node, requested };
  });
  for (const course of courses) {
    if (Object.keys(course.gradeAllocations ?? {}).some(g => !course.sections || !(course.grades ?? grades).includes(g))) {
      return fail(`Allocate seats in ${course.title} only to eligible grades.`);
    }
  }

  const placements: (() => void)[] = [];
  for (const [grade, students] of byGrade) {
    const pool = students.filter(i => !explicit.has(i));
    const fixed = students.filter(i => explicit.has(i));
    const attending = [...fixed, ...visitors.filter(i => gradeOf(i) === grade)];
    const reserved = courses.map((_, c) => attending.filter(i => explicit.get(i)!.some(e => e.courseIndex === c)).length);
    const available = new Set(courses.flatMap((c,i) =>
      c.sections && (!c.grades || c.grades.includes(grade)) ? [i] : []));

    // Each grade's students are interchangeable within a disjoint choice
    // group. Route counts first, then deal consecutive seats around a shuffled
    // circle. A course can use at most one turn through the circle.
    function group(choices: number[], count?: number, min = count ?? 0, max = count ?? choices.length) {
      const node = flow.node();
      const total = (count ?? 0) * pool.length;
      if (count === undefined) flow.connect(root, node, 0, max * pool.length);
      else flow.demand(root, node, min * pool.length, total, max * pool.length);
      const seats = choices.map(c => {
        const course = courses[c]!;
        const limit = limits[c]!;
        const pinned = reserved[c]!;
        flow.connect(root, limit.node, pinned);
        const quota = course.gradeAllocations && (course.gradeAllocations[grade] ?? 0) - pinned;
        const desired = limit.requested || (count === undefined ? pool.length : Math.ceil(total / choices.length));
        return flow.connect(node, limit.node, quota ?? 0, Math.min(pool.length, quota ?? pool.length),
          preference(course, grades, grade, desired) - pinned);
      });
      placements.push(() => {
        const order = shuffle([...pool]);
        let cursor = 0;
        for (const [index, c] of choices.entries()) {
          const n = seats[index]!();
          for (let i = 0; i < n; i++) members[c]!.add(order[cursor++ % pool.length]!);
        }
      });
    }

    const academic = (c: number) => courses[c]!.countsTowardLoad !== false;
    const bounds = school.courseLoads?.[grade];
    const load = bounds?.target ?? school.coursesPerStudent;
    const remaining: number[] = [];
    let required = 0;
    for (const rule of rules.filter(r => r.grade === grade)) {
      const choices = rule.courseSettingsIds.map(id => courses.findIndex(c => c.settingsId === id));
      for (const c of choices) {
        if (!available.delete(c)) return fail(`Choose distinct eligible courses for grade ${grade}.`);
      }
      if (rule.kind === "optional") {
        remaining.push(...choices);
        continue;
      }
      const count = rule.kind === "choose-several" ? rule.count : rule.kind === "required" ? choices.length : 1;
      if (count > choices.length || fixed.some(i => explicit.get(i)!.filter(e => choices.includes(e.courseIndex)).length !== count)) {
        return fail(`Grade ${grade} requires ${count} distinct courses from ${rule.courseSettingsIds.join(", ")}.`);
      }
      const counted = choices.filter(academic).length;
      if (load !== undefined && count < choices.length && counted && counted < choices.length) {
        return fail(`Grade ${grade} needs alternatives that count equally toward the course load.`);
      }
      required += Math.min(count, counted);
      group(choices, count);
    }
    for (const c of available) {
      const course = courses[c]!;
      if ((load !== undefined && academic(c)) || course.classSize || course.gradeAllocations) remaining.push(c);
      else group([c], 1);
    }
    const electives = remaining.filter(academic);
    const other = remaining.filter(c => !academic(c));
    if (other.length) group(other);
    if (load === undefined) group(electives);
    else {
      const min = Math.max(0, (bounds?.min ?? load) - required);
      const max = Math.min(electives.length, (bounds?.max ?? load) - required);
      if (min > max) return fail(`Grade ${grade} cannot meet a load of ${load} courses. ` +
        `There are ${required} required courses and ${electives.length} eligible electives.`);
      if (bounds) for (const i of fixed) {
        const actual = explicit.get(i)!.filter(e => academic(e.courseIndex)).length;
        if (actual < bounds.min || actual > bounds.max) {
          return loadError(grade, `Fixed student ${i} has ${actual} academic courses. Choose ${bounds.min}–${bounds.max}.`);
        }
      }
      group(bounds ? shuffle(electives) : electives, Math.max(min, Math.min(max, load - required)), min, max);
    }
  }
  if (!flow.solve()) {
    // Retry before placing students, so the section planner can quantify the
    // shortfall without relaxing eligibility, exact sizes or grade allocations.
    if (!relaxCapacity && school.maxClassSize) {
      return assignCourses(school, schoolIndex, gradeOf, members, shuffle, true);
    }
    if (school.courseLoads) return fail("Cannot fit grade course loads. Adjust load bounds, grade allocations or section capacities.");
    return fail("Reconcile required courses, grade allocations and section capacities.");
  }
  for (const place of placements) place();
  return { valid: true, data: undefined, diagnostics: [] };
}
