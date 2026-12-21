import { generateMersenne32Randomizer } from "@faker-js/faker";
import { z } from "zod";
import type { ResolvedDistrictConfig, Result } from "./config.js";

const ids = z.array(z.int().nonnegative());
export const studentPrograms = z.array(z.strictObject({
  settingsId: z.int().nonnegative(),
  /** Probability of participating, in addition to guaranteed placements. */
  participationRate: z.number().min(0).max(1).optional(),
  studentIndexes: ids.optional(),
  rules: z.array(z.strictObject({
    grade: z.string().min(1),
    /** Scheduled course settings IDs, including exceptions to grade eligibility. */
    require: ids.optional(),
    prefer: ids.optional(),
    exclude: ids.optional()
  })).min(1)
}));

type School = ResolvedDistrictConfig["schools"][number];
type Policy = { prefer: Set<number>; require: Set<number>; exclude: Set<number>; students: number[] };
export type Programs = { groups: Map<string, Policy[]>; students: Map<number, Policy> };

export function planPrograms(school: School, index: number, seed: number, gradeOf: (i: number) => string): Result<Programs> {
  const groups = new Map<string, Policy[]>();
  const students = new Map<number, Policy>();
  const programs = school.studentPrograms ?? [];
  const plans = new Map<string, Policy>();
  const seen = new Set<number>();
  for (const [j, program] of programs.entries()) {
    function fail(message: string): Result<never> {
      return { valid: false, diagnostics: [{ severity: "error", code: "invalid_program",
        path: `schools[${index}].studentPrograms[${j}]`, message }] };
    }
    if (seen.has(program.settingsId)) return fail("Choose a distinct program settings ID.");
    seen.add(program.settingsId);
    for (const rule of program.rules) {
      if (!school.grades.includes(rule.grade)) return fail("Choose a grade at this school.");
      for (const id of [...rule.require ?? [], ...rule.exclude ?? [], ...rule.prefer ?? []]) {
        if (!school.courses.some(c => c.settingsId === id && c.sections)) return fail(`Choose a scheduled course instead of ${id}.`);
      }
    }
    for (const i of program.studentIndexes ?? []) {
      if (i >= school.counts.students || !program.rules.some(r => r.grade === gradeOf(i)))
        return fail(`Choose a student covered by the program instead of student ${i}.`);
    }
  }
  const selections = programs.map(program => {
    const random = generateMersenne32Randomizer();
    random.seed([seed, school.settingsId ?? index, 99, program.settingsId]);
    const pinned = new Set(program.studentIndexes);
    return { program, participates(i: number, grade: string) {
      const draw = random.next();
      return pinned.has(i) || (draw < (program.participationRate ?? 0) && program.rules.some(r => r.grade === grade));
    } };
  });
  for (const grade of school.grades) groups.set(grade, []);
  for (let i = 0; i < school.counts.students; i++) {
    const grade = gradeOf(i);
    const active = selections.filter(p => p.participates(i, grade)).map(p => p.program);
    const key = JSON.stringify([grade, ...active.map(p => p.settingsId)]);
    let policy = plans.get(key);
    if (!policy) {
      const rules = active.flatMap(p => p.rules.filter(r => r.grade === grade));
      policy = { prefer: new Set(rules.flatMap(r => r.prefer ?? [])),
        require: new Set(rules.flatMap(r => r.require ?? [])),
        exclude: new Set(rules.flatMap(r => r.exclude ?? [])), students: [] };
      plans.set(key, policy);
      groups.get(grade)!.push(policy);
    }
    students.set(i, policy);
    policy.students.push(i);
  }
  return { valid: true, data: { groups, students }, diagnostics: [] };
}
