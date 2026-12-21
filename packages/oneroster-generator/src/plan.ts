import { z } from "zod";
import { sha256 } from "@noble/hashes/sha2";
import { bytesToHex } from "@noble/hashes/utils";
import { canonicalJson, freeze } from "./canonical.js";
import { generationSeeds, invalidConfig, identifySettings, resolveDistrict, type DistrictConfig, type SchoolConfig, type GeneratorDiagnostic, type ResolvedDistrictConfig, type Result } from "./config.js";
import type { Population } from "./population.js";
import type { SchoolSchedule } from "./timetable.js";

/** Decisions made before generating people or allocating exported IDs. */
export interface GenerationPlan {
  /** Stable digest of the inputs and all reviewed decisions. */
  readonly revisionId: string;
  /** Input with stable settings IDs, suitable for editing and replay. */
  readonly config: Readonly<DistrictConfig>;
  /** Effective settings and derived counts in generation order. */
  readonly settings: ResolvedDistrictConfig;
  /** Primary student grades and contributing seats for each school. */
  readonly populations: Population[];
  /** District totals, counting shared people once and each dated enrollment separately. */
  readonly counts: {
    /** Primary students. */
    students: number;
    /** Distinct teachers. */
    teachers: number;
    /** All sections including those omitted from export. */
    sections: number;
    /** Student seats, including visits. */
    studentEnrollments: number;
    /** Teaching responsibilities. */
    teacherEnrollments: number;
  };
  /** School, course and section positions follow the effective settings. */
  readonly schedules: SchoolSchedule[];
  /** Planning warnings, including unchecked constraints. */
  readonly diagnostics: GeneratorDiagnostic[];
}

function population({ population, counts, grades, overrides }: ResolvedDistrictConfig["schools"][number]): Population {
  if (population) return population;
  const specified = new Map(overrides?.students?.map(student => [student.index, student.grade]));
  const totals = new Map(grades.map(grade => [grade, 0]));
  const studentGrades = Array.from({ length: counts.students }, (_, i) => {
    const grade = specified.get(i) ?? grades[i % grades.length]!;
    totals.set(grade, totals.get(grade)! + 1);
    return grade;
  });
  return { studentGrades, totals: [...totals].map(([grade, students]) => ({ grade, students, contributions: [] })) };
}

function countDistrict(settings: ResolvedDistrictConfig, schedules: SchoolSchedule[]): GenerationPlan["counts"] {
  const counts = { students: 0, teachers: 0, sections: 0, studentEnrollments: 0, teacherEnrollments: 0 };
  for (const [i, school] of settings.schools.entries()) {
    counts.students += school.counts.students;
    counts.teachers += school.counts.teachers;
    counts.sections += school.counts.classes;
    const schedule = schedules[i]!;
    for (const sections of schedule.students) {
      for (const members of sections) counts.studentEnrollments += members.length;
    }
    if (school.teachingAssignments) counts.teacherEnrollments += school.teachingAssignments.length;
    else for (const sections of schedule.teachers) {
      for (const teacher of sections) if (teacher !== undefined) counts.teacherEnrollments++;
    }
  }
  for (const shared of settings.sharedTeachers ?? []) counts.teachers -= shared.hosts.length;
  return counts;
}

/** Resolve the full district including enrollment and scheduling checks. */
export function previewGeneration(input: DistrictConfig = {}): Result<GenerationPlan> {
  const config = identifySettings(input);
  if (!config.valid) return config;
  const schedules: SchoolSchedule[] = [];
  const result = resolveDistrict(config.data, schedules);
  if (!result.valid) return result;
  const { diagnostics } = result;
  const { schools, ...district } = result.data;
  const populations = schools.map(population);
  const counts = countDistrict(result.data, schedules);
  const hash = sha256.create().update(canonicalJson([config.data, district, counts, diagnostics]));
  schools.forEach((school, index) => hash.update(canonicalJson([school, schedules[index], school.population ? undefined : populations[index]])));
  const data = freeze({ revisionId: bytesToHex(hash.digest()), config: config.data, settings: result.data, populations, counts, schedules, diagnostics });
  reviewed.add(data);
  return { valid: true, diagnostics, data };
}

const reviewed = new WeakSet<GenerationPlan>();

export function checkReview(plan: GenerationPlan, current?: DistrictConfig): Result<GenerationPlan> {
  const config = current === undefined ? undefined : identifySettings(current);
  if (reviewed.has(plan) && (!config || (config.valid && canonicalJson(config.data) === canonicalJson(plan.config)))) {
    return { valid: true, data: plan, diagnostics: plan.diagnostics };
  }
  return { valid: false, diagnostics: [{
    severity: "error", path: "plan", code: "stale_plan",
    message: "Preview the current settings again and use the returned plan."
  }] };
}

const reroll = generationSeeds.extend({
  lockStudents: z.array(z.strictObject({ schoolSettingsId: z.int().nonnegative(), index: z.int().nonnegative() })).optional()
});

/** Independent seed changes and optional full schedules to pin before recomputing. */
export type RerollOptions = z.infer<typeof reroll>;

/** Preserve existing overrides and convert selected students' reviewed schedules into explicit placements. */
export function rerollPlan(plan: GenerationPlan, options: RerollOptions): Result<GenerationPlan> {
  const review = checkReview(plan);
  if (!review.valid) return review;
  const parsed = reroll.safeParse(options);
  if (!parsed.success) return invalidConfig(parsed.error);
  const { lockStudents = [], ...seeds } = parsed.data;
  const config: DistrictConfig = structuredClone(plan.config);
  config.seeds = { ...config.seeds, ...seeds };
  const schools = new Map(plan.settings.schools.map((school, i) => [school.settingsId, i]));
  const locks = new Map<number, Set<number>>();
  for (const [i, { schoolSettingsId, index }] of lockStudents.entries()) {
    const school = schools.get(schoolSettingsId);
    if (school === undefined || index >= plan.settings.schools[school]!.counts.students || locks.get(school)?.has(index)) {
      return { valid: false, diagnostics: [{
        severity: "error", code: "invalid_lock", path: `lockStudents[${i}]`,
        message: "Choose an existing student once at the primary school."
      }] };
    }
    const selected = locks.get(school) ?? new Set<number>();
    selected.add(index);
    locks.set(school, selected);
  }
  for (const [i, selected] of locks) {
    const school = config.schools![i]!;
    type Lock = NonNullable<SchoolConfig["placementLocks"]>[number];
    const students = new Map<number, Lock>(school.placementLocks?.map(s => [s.index, s]));
    for (const index of selected) students.set(index, { index, enrollments: [] });
    plan.schedules[i]!.students.forEach((sections, courseIndex) => {
      const courseSettingsId = plan.settings.schools[i]!.courses[courseIndex]!.settingsId;
      sections.forEach((members, sectionIndex) => {
        for (const index of members) {
          if (selected.has(index)) students.get(index)!.enrollments.push({ courseIndex, courseSettingsId, sectionIndex });
        }
      });
    });
    school.placementLocks = [...students.values()];
  }
  return previewGeneration(config);
}
