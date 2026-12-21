import { generateMersenne32Randomizer } from "@faker-js/faker";
import { z } from "zod";
import type { GeneratorDiagnostic, SchoolConfig } from "./config.js";
import type { ResolvedCourse } from "./courses.js";

const size = z.int().positive();
export const classSize = z.union([
  z.strictObject({
    /** Students in each section. */
    exact: size
  }),
  z.strictObject({
    /** Average students per section with seeded variation. */
    target: size
  }),
  z.strictObject({
    /** Inclusive minimum students per section. */
    min: size,
    /** Inclusive maximum students per section. */
    max: size
  }).refine(range => range.min <= range.max)
]);

function resolveSizes(rule: z.infer<typeof classSize>, sections: number, seed: number[]) {
  const random = generateMersenne32Randomizer();
  random.seed(seed);
  if ("exact" in rule) return Array<number>(sections).fill(rule.exact);
  if ("min" in rule) return Array.from({ length: sections },
    () => rule.min + Math.floor(random.next() * (rule.max - rule.min + 1)));

  // Paired deviations keep the requested mean exact, even with an odd section count.
  const sizes = Array<number>(sections).fill(rule.target);
  if (rule.target === 1) return sizes;
  for (let i = 1; i < sections; i += 2) {
    const offset = 1 + Math.floor(random.next() * Math.ceil(rule.target / 10));
    sizes[i - 1]! -= offset;
    sizes[i]! += offset;
  }
  for (let i = sections - 1; i > 0; i--) {
    const j = Math.floor(random.next() * (i + 1));
    [sizes[i], sizes[j]] = [sizes[j]!, sizes[i]!];
  }
  return sizes;
}

export const populationSources = z.array(z.strictObject({
  /** Grade whose population these courses establish. */
  grade: z.string().min(1),
  /** One offering or a group of alternatives by settings ID. */
  courseSettingsIds: z.array(z.int().nonnegative()).min(1)
}));

/** Distinct student population established by course offerings. */
export interface Population {
  /** Grade by zero-based student position, including reservations. */
  studentGrades: string[];
  /** Headcount and contributing seats for each school grade. */
  totals: {
    /** School grade. */
    grade: string;
    /** Distinct students in this grade. */
    students: number;
    /** Courses used to derive the total. */
    contributions: {
      /** School offering identity. */
      courseSettingsId: number;
      /** Seats allocated to this grade. */
      students: number;
      /** Planned section sizes across all eligible grades. */
      sectionSizes: number[];
    }[];
  }[];
}

export function derivePopulation(plan: SchoolConfig, grades: string[], courses: ResolvedCourse[],
  seed: number, index: number, diagnostics: GeneratorDiagnostic[]): Population | undefined {
  if (!plan.populationSources) return;
  const path = `schools[${index}].populationSources`;
  function fail(message: string, field = path) {
    diagnostics.push({ severity: "error", code: "invalid_population", path: field, message });
  }
  const sources = new Map(plan.populationSources.map(source => [source.grade, source]));
  if (sources.size !== plan.populationSources.length || sources.size !== grades.length ||
    new Set(grades).size !== grades.length || grades.some(g => !sources.has(g))) {
    fail("Choose exactly one population source for every school grade.");
    return;
  }
  const totals: Population["totals"] = [];
  for (const grade of grades) {
    const source = sources.get(grade)!;
    const contributions: Population["totals"][number]["contributions"] = [];
    if (new Set(source.courseSettingsIds).size !== source.courseSettingsIds.length) {
      fail(`List each course only once in the population source for grade ${grade}.`);
      return;
    }
    for (const courseSettingsId of source.courseSettingsIds) {
      const course = courses.find(c => c.settingsId === courseSettingsId);
      if (!course?.sections || !course.classSize || !(course.grades ?? grades).includes(grade)) {
        fail(`Choose a scheduled course with class size and grade ${grade} eligibility for settings ID ${courseSettingsId}.`);
        return;
      }
      const sectionSizes = resolveSizes(course.classSize, course.sections, [seed, plan.settingsId ?? index, 92, courseSettingsId]);
      const seats = sectionSizes.reduce((n, size) => n + size, 0);
      const eligible = course.grades ?? grades;
      const allocation = course.gradeAllocations;
      if ((!allocation && eligible.length > 1) || (allocation &&
        (!Object.hasOwn(allocation, grade) || Object.keys(allocation).some(g => !eligible.includes(g)) ||
          Object.values(allocation).reduce((n, count) => n + count, 0) !== seats))) {
        fail(`Allocate all ${seats} seats in ${course.title} across eligible grades, including grade ${grade}.`,
          `schools[${index}].courses[${courses.indexOf(course)}].gradeAllocations`);
        return;
      }
      contributions.push({ courseSettingsId, sectionSizes, students: allocation?.[grade] ?? seats });
    }
    totals.push({ grade, contributions, students: contributions.reduce((n, c) => n + c.students, 0) });
  }
  const count = totals.reduce((n, t) => n + t.students, 0);
  const remaining = new Map(totals.map(t => [t.grade, t.students]));
  const studentGrades = new Array<string>(count);
  for (const { index: position, grade } of plan.overrides?.students ?? []) {
    if (!grade || position >= count || !remaining.has(grade)) continue;
    const seats = remaining.get(grade)!;
    if (!seats) {
      fail(`Student overrides exceed the population for grade ${grade}.`);
      return;
    }
    studentGrades[position] = grade;
    remaining.set(grade, seats - 1);
  }
  let cursor = 0;
  for (const [grade, seats] of remaining) {
    for (let i = 0; i < seats; i++) {
      while (studentGrades[cursor] !== undefined) cursor++;
      studentGrades[cursor++] = grade;
    }
  }
  return { totals, studentGrades };
}
