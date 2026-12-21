import type { Programs } from "./programs.js";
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
export function populationSizes(school: School, id: number | undefined) {
  return school.population?.totals.flatMap(t => t.contributions).find(c => c.courseSettingsId === id)?.sectionSizes;
}

export function usesRequirements(school: School) {
  return !!school.studentPrograms?.length || !!school.courseLoads || !!school.enrollmentRequirements || school.courses.some(c => c.countsTowardLoad === false || c.gradeAllocations || c.gradeWeights || c.classSize);
}

function preference(course: School["courses"][number], grades: string[], grade: string, seats: number) {
  const eligible = course.grades ?? grades;
  const weight = (g: string) => course.gradeWeights?.[g] ?? 1;
  const sum = eligible.reduce((n,g) => n + weight(g), 0);
  return Math.round(seats * (sum ? weight(grade) / sum : 1 / eligible.length));
}

export function assignCourses(school: School, schoolIndex: number, gradeOf: (i: number) => string,
  members: Set<number>[], shuffle: (students: number[]) => number[], programs?: Programs, relaxCapacity = false): Result<void> {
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
    const exact = size && "exact" in size ? size.exact * course.sections :
      populationSizes(school, course.settingsId)?.reduce((sum, n) => sum + n, 0);
    const target = size && "target" in size ? size.target * course.sections : undefined;
    const min = size && "min" in size ? size.min * course.sections : 0;
    const max = size && "max" in size ? size.max * course.sections : Infinity;
    const capacity = (relaxCapacity && !size && !course.gradeAllocations && !course.cohortSeats) || school.classSizePolicy === "overfill" || !school.maxClassSize ? Infinity : school.maxClassSize * course.sections;
    const requested = exact ?? allocated ?? target ?? min;
    const node = flow.node();
    const upper = Math.min(max, capacity, exact ?? school.counts.students + visitors.length);
    if (target !== undefined && exact === undefined && allocated === undefined) {
      flow.demand(node, root, 0, Math.min(target, upper), upper);
    } else flow.connect(node, root, Math.max(min, exact ?? allocated ?? 0), upper);
    return { node, requested };
  });
  for (const course of courses) {
    if (Object.keys(course.gradeAllocations ?? {}).some(g => !course.sections || !(course.grades ?? grades).includes(g))) {
      return fail(`Allocate seats in ${course.title} only to eligible grades.`);
    }
  }

  const placements: (() => void)[] = [];
  // Students following different rules still draw from the same grade quotas.
  const partitions = [...byGrade].flatMap(([grade, all]) => {
    const groups = programs?.groups.get(grade);
    const targets = courses.map((course, c) => {
      const node = limits[c]!.node;
      if (!groups || !course.gradeAllocations) return node;
      const quota = flow.node();
      flow.connect(quota, node, course.gradeAllocations[grade] ?? 0);
      return quota;
    });
    const defaults = { students: all, prefer: new Set<number>(), require: new Set<number>(), exclude: new Set<number>() };
    return (groups?.length ? groups : [defaults]).map((policy, position) => ({ grade, targets, policy, position }));
  });
  for (const { grade, targets, policy, position } of partitions) {
    const { students, require, exclude } = policy;
    const pool = students.filter(i => !explicit.has(i));
    const fixed = students.filter(i => explicit.has(i));
    const attending = [...fixed, ...visitors.filter(i => position === 0 && gradeOf(i) === grade)];
    const reserved = courses.map((_, c) => attending.filter(i => explicit.get(i)!.some(e => e.courseIndex === c)).length);
    if (programs) reserved.forEach((n,c) => {
      if (n) flow.connect(root, targets[c]!, n);
    });
    const available = new Set(courses.flatMap((c,i) =>
      c.sections && !exclude.has(c.settingsId!) && (require.has(c.settingsId!) || !c.grades || c.grades.includes(grade)) ? [i] : []));

    // Each grade's students are interchangeable within a disjoint choice
    // group. Route counts first, then deal consecutive seats around a shuffled
    // circle. A course can use at most one turn through the circle.
    function group(choices: number[], count?: number, min = count ?? 0, max = count ?? choices.length) {
      const node = flow.node();
      const total = (count ?? 0) * pool.length;
      if (count === undefined) flow.connect(root, node, 0, max * pool.length);
      else flow.demand(root, node, min * pool.length, total, max * pool.length);
      const preferred = (c: number) => policy.prefer.has(courses[c]!.settingsId!);
      const interested = choices.some(preferred);
      if (interested) choices.sort((a,b) => Number(preferred(b)) - Number(preferred(a)));
      const seats = choices.map(c => {
        const course = courses[c]!;
        const limit = limits[c]!;
        const pinned = reserved[c]!;
        if (!programs) flow.connect(root, targets[c]!, pinned);
        const quota = !programs && course.gradeAllocations ? (course.gradeAllocations[grade] ?? 0) - pinned : undefined;
        const desired = limit.requested || (count === undefined ? pool.length : Math.ceil(total / choices.length));
        return flow.connect(node, targets[c]!, quota ?? 0, Math.min(pool.length, quota ?? pool.length),
          interested ? (preferred(c) ? pool.length : 0) : preference(course, grades, grade, desired) - pinned);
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
    const gradeRules = rules.filter(r => r.grade === grade).map(rule => ({
      ...rule,
      chosen: rule.courseSettingsIds.filter(id => require.has(id)).length,
      courseSettingsIds: rule.courseSettingsIds.filter(id => !require.has(id) && !exclude.has(id))
    }));
    const overrides = [...require];
    if (overrides.some(id => exclude.has(id))) return fail(`Student ${students[0]} has conflicting program requirements.`);
    if (overrides.length) gradeRules.unshift({ grade, chosen: 0, kind: "required", courseSettingsIds: overrides });
    for (const rule of gradeRules) {
      const choices = rule.courseSettingsIds.map(id => courses.findIndex(c => c.settingsId === id));
      for (const c of choices) {
        if (!available.delete(c)) return fail(`Choose distinct eligible courses for grade ${grade}.`);
      }
      if (rule.kind === "optional") {
        remaining.push(...choices);
        continue;
      }
      const count = rule.kind === "required" ? choices.length : (rule.kind === "choose-several" ? rule.count : 1) - rule.chosen;
      if (count < 0) return fail(`Too many fixed choices for grade ${grade}.`);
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
      return assignCourses(school, schoolIndex, gradeOf, members, shuffle, programs, true);
    }
    if (school.courseLoads) return fail("Cannot fit grade course loads. Adjust load bounds, grade allocations or section capacities.");
    return fail("Reconcile required courses, grade allocations and section capacities.");
  }
  for (const place of placements) place();
  return { valid: true, data: undefined, diagnostics: [] };
}
