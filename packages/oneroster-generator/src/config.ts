import { applyPlacementLocks } from "./placement-locks.js";
import { searchPeriods, type PeriodChoices } from "./search.js";
import { studentPrograms } from "./programs.js";
import { checkWorkloads, teacherWorkload } from "./workload.js";
import type { TeachingAssignment } from "./responsibilities.js";
import { shareQualifications, sharedTeachers, checkVisits, checkSharing, visitingStudents, visitorSeats } from "./sharing.js";
import { enrollmentRequirements, usesRequirements } from "./requirements.js";
/**
 config.ts
 @nicelion/oneroster-generator
 
 Created by Ian Thompson on December 14th 2026
 ianthompson@nicelion.com
 https://www.nicelion.com
 
 Copyright (c) 2026 Nice Lion Technologies LLC. All Rights Reserved.
 
*/

import { bellSchedule, meeting } from "./bells.js";
import { derivePopulation, classSize, populationSources, type Population } from "./population.js";
import { orderSettings } from "./settings-identity.js";
import { reserveFamilies } from "./explicit.js";
import { familySettings, resolveFamilies, type FamilySettings } from "./families.js";
import { planTeaching } from "./teaching.js";
import { planSchedule, type SchoolSchedule } from "./timetable.js";
import { applyCohorts } from "./cohorts.js";
import { planEnrollments } from "./enrollments.js";
import { isOffering, planCourses, type ResolvedCourse } from "./courses.js";
import { idFormats, type IdKind } from "./identity.js";
import { calendar, checkCalendar, resolveCalendar } from "./calendar.js";
import { previewEmail, previewUsername } from "./addresses.js";
import { defaultPrefixes } from "./engine.js";
import { z } from "zod";

/** A configuration or roster diagnostic. */
export interface GeneratorDiagnostic {
  /** Errors prevent generation. Warnings accompany successful results. */
  severity: "error" | "warning";
  /** Stable machine-readable reason. */
  code: string;
  /** Human-readable description. */
  message: string;
  /** Configuration location, using zero-based array indexes. */
  path?: string;
  /** Zero-based index of the failing scenario operation. */
  operationIndex?: number;
  /** Available candidates when a group selection exceeds eligibility. */
  eligibleCount?: number;
  /** Required seats. */
  expected?: number;
  /** Available seats before applying a class size policy. */
  actual?: number;
  /** Required seats beyond capacity. */
  missingSeats?: number;
  /** Explicit remedy used to resolve the shortfall. */
  appliedPolicy?: "add-sections" | "overfill" | "skip";
  /** Stable course identity when configured. */
  courseSettingsId?: number;
  /** Alternatives for a section capacity conflict. */
  proposedChanges?: (
    | {
        /** Class size policy to select. */
        policy: "add-sections";
        /** Total sections after expansion. */
        sections: number;
      }
    | {
        /** Class size policy to select. */
        policy: "overfill";
        /** Largest class with balanced placements. */
        largestClass: number;
      }
    | {
        /** Class size policy to select. */
        policy: "skip";
        /** Students missing this course. */
        unplaced: number;
      }
  )[];
}

/** A successful value or failure diagnostics without a partial value. */
export type Result<T> =
  | {
      /** Generation succeeded. */
      valid: true;
      /** Complete result. */
      data: T;
      /** Non-blocking warnings. */
      diagnostics: GeneratorDiagnostic[];
    }
  | {
      /** Generation failed. */
      valid: false;
      /** Reasons generation failed. */
      diagnostics: GeneratorDiagnostic[];
    };

const count = z.int().nonnegative();
export const generationSeeds = z.strictObject({
  names: count.optional(), placements: count.optional(), staffing: count.optional()
});
const text = z.string().refine((value) => value.trim().length > 0);
const counts = z.strictObject({
  students: count,
  teachers: count,
  admins: count,
  parentsPerStudent: count,
  courses: count,
  classes: count,
});
const identity = z.strictObject({
  name: text.optional(),
  sourcedId: text.optional(),
  abbreviation: text.optional(),
});
const terms = z.array(text).min(1).optional();
const courseDefinition = z.strictObject({
  grades: z.array(text).min(1).optional(),
  instructionalCategory: text.optional(),
  subjects: z.array(text).optional(),
  scedCode: z.string().regex(/^\d{5}$/).optional(),
});
const catalogEntry = courseDefinition.extend({ settingsId: count, title: text });
const course = courseDefinition.extend({
  scheduled: z.boolean().optional(),
  requiresTeacher: z.boolean().optional(),
  includeInExport: z.boolean().optional(),
  countsTowardLoad: z.boolean().optional(),
  meeting: meeting.optional(),
  catalogId: count.optional(),
  settingsId: count.optional(),
  allowGradeMismatch: z.boolean().optional(),
  terms,
  title: z.string().optional(),
  sections: count.optional(),
  /** Exact seats by cohort ID for each section, in section order. */
  cohortSeats: z.array(z.record(text, z.int().positive())).min(1).optional(),
  /** Keep each eligible classroom together in its own section. */
  keepCohorts: z.boolean().optional(),
  /** Section sizes used to establish a course-driven population. */
  classSize: classSize.optional(),
  /** Relative grade preferences among eligible students. Omitted weights default to one. */
  gradeWeights: z.record(text, z.number().nonnegative()).optional(),
  /** Number of seats assigned to each grade in a mixed-grade offering. */
  gradeAllocations: z.record(text, count).optional(),
});
const templates = z
  .strictObject({ student: text, teacher: text, admin: text, parent: text })
  .partial();
const settings = z.strictObject({
  bellSchedule: bellSchedule.optional(),
  periodsPerDay: z.int().positive().optional(),
  scheduleConflictPolicy: z.enum(["add-periods", "add-sections", "skip", "allow-conflicts", "error"]).optional(),
  teacherWorkload: teacherWorkload.optional(),
  maxClassesPerTeacher: z.int().positive().optional(),
  qualificationPolicy: z.enum(["strict", "preferred", "unrestricted"]).optional(),
  staffing: z.enum(["explicit", "derived"]).optional(),
  teacherCapacityPolicy: z.enum(["overload", "add-teachers", "skip", "error"]).optional(),
  classSizePolicy: z.enum(["overfill", "add-sections", "skip", "error"]).optional(),
  maxClassSize: z.int().positive().optional(),
  coursesPerStudent: count.optional(),
  terms,
  counts: counts.partial().optional(),
  grades: z.array(text).min(1).optional(),
  courses: z.array(course).optional(),
  collisionPolicy: z.enum(["suffix", "reject", "allow"]).optional(),
  usernames: templates.optional(),
  emails: templates.optional(),
  domain: text.optional(),
});
const person = z.strictObject({
  index: count,
  sourcedId: text.optional(),
  givenName: text.optional(),
  familyName: text.optional(),
  email: text.optional(),
  username: text.optional(),
});
export const studentOverride = person.extend({ grade: text.optional() });
export const personOverride = person;
export const overrides = z
  .strictObject({
    students: z.array(studentOverride.extend({
      enrollments: z.array(z.strictObject({
        courseIndex: count,
        courseSettingsId: count.optional(),
        sectionIndex: count.optional(),
      })).optional(),
    })),
    parents: z.array(person),
    teachers: z.array(person.extend({
      unavailable: z.array(meeting).optional(),
      qualifications: z.array(text).optional(),
      subjects: z.array(text).optional(),
      assignments: z.array(z.strictObject({
        responsibility: z.enum(["lead", "co-teacher", "support"]).optional(),
        beginDate: z.iso.date().optional(),
        endDate: z.iso.date().optional(),
        courseIndex: count,
        courseSettingsId: count.optional(),
        sectionIndex: count.optional(),
      })).optional(),
    })),
    admins: z.array(person),
  })
  .partial();
const school = identity.extend({
  placementLocks: z.array(z.strictObject({
    index: count,
    enrollments: z.array(z.strictObject({
      courseIndex: count, courseSettingsId: count.optional(), sectionIndex: count
    }))
  })).optional(),
  /** Grade-specific requirements and alternatives by offering identity. */
  enrollmentRequirements: enrollmentRequirements.optional(),
  studentPrograms: studentPrograms.optional(),
  /** Academic courses by grade. Omit to derive from enrollment requirements. */
  courseLoads: z.record(text, z.strictObject({ min: count, target: count, max: count })).optional(),
  /** One source per grade. Omit for student-driven generation. */
  populationSources: populationSources.optional(),
  settingsId: count.optional(),
  overrides: overrides.optional(),
  ...settings.shape,
  idFormats: idFormats.optional(),
});
export const district = z.strictObject({
  /** Explicit scheduling uses a fixed day unless a conflict policy is selected. */
  scheduling: z.strictObject({
    level: z.enum(["roster-only", "periods", "master"]),
    /** Four, 32 (default), or 256 deterministic district attempts. */
    strategy: z.enum(["fast", "balanced", "thorough"]).optional(),
    /** Override the strategy budget, including the initial placement. */
    maxAttempts: z.int().positive().optional()
  }).optional(),
  sharedTeachers: sharedTeachers.optional(),
  visitingStudents: visitingStudents.optional(),
  courseCatalog: z.array(catalogEntry).optional(),
  families: familySettings.optional(),
  /** Promote selected planning warning codes to generation errors. */
  strictWarnings: z.array(text).optional(),
  seed: count.optional(),
  seeds: generationSeeds.optional(),
  nameScope: z.enum(["school", "district"]).optional(),
  calendar: calendar.optional(),
  idFormats: idFormats.optional(),
  idPrefixes: z
    .partialRecord(
      z.enum(Object.keys(defaultPrefixes) as (keyof typeof defaultPrefixes)[]),
      text,
    )
    .optional(),
  district: identity.optional(),
  defaults: settings.optional(),
  schools: z.array(school).optional(),
  schoolCount: count.max(10000).optional(),
  systemName: text.optional(),
  systemCode: text.optional(),
});

export const generationSettings = district.pick({
  seed: true, calendar: true, idFormats: true, idPrefixes: true, defaults: true
}).extend({
  families: familySettings.omit({ explicit: true }).partial().optional(),
  district: identity.pick({ abbreviation: true }).optional(),
  schools: z.record(text, school.omit({ settingsId: true, name: true, sourcedId: true, overrides: true })).optional()
});

/** Future generation conventions, with school overrides keyed by saved sourced ID. */
export type GenerationSettings = Pick<DistrictConfig, "seed" | "calendar" | "idFormats" | "idPrefixes" | "defaults"> & {
  /** Future family preferences without baseline reservations. */
  families?: Partial<Omit<FamilySettings, "explicit">>;
  /** District abbreviation for generated usernames, addresses, and IDs. */
  district?: Pick<NonNullable<DistrictConfig["district"]>, "abbreviation">;
  /** Overrides indexed by exact school sourced ID. */
  schools?: Record<string, Omit<SchoolConfig, "settingsId" | "name" | "sourcedId" | "overrides">>;
};

/** Seed, district identity, defaults, and either a school list or count. */
export type DistrictConfig = z.infer<typeof district>;
/** Organization identity and settings specific to a single school. */
export type SchoolConfig = z.infer<typeof school>;
type ResolvedSettings = {
  bellSchedule?: SchoolConfig["bellSchedule"];
  periodsPerDay?: number;
  scheduleConflictPolicy?: SchoolConfig["scheduleConflictPolicy"];
  teacherWorkload?: SchoolConfig["teacherWorkload"];
  maxClassesPerTeacher?: number;
  qualificationPolicy?: SchoolConfig["qualificationPolicy"];
  staffing?: SchoolConfig["staffing"];
  teacherCapacityPolicy?: SchoolConfig["teacherCapacityPolicy"];
  classSizePolicy?: SchoolConfig["classSizePolicy"];
  maxClassSize?: number;
  coursesPerStudent?: number;
  terms?: string[];
  emails: z.infer<typeof templates>;
  usernames: z.infer<typeof templates>;
  collisionPolicy: "suffix" | "reject" | "allow";
  courses?: z.infer<typeof course>[];
  counts: z.infer<typeof counts>;
  grades: string[];
  domain: string;
};
/** The effective settings for every school in generation order. */
export type ResolvedDistrictConfig = Omit<
  DistrictConfig,
  "schoolCount" | "schools" | "defaults" | "calendar"
> & {
  /** Effective school year and named terms. */
  calendar: Required<NonNullable<DistrictConfig["calendar"]>>;
  /** Seed used for this district. */
  seed: number;
  /** Effective district defaults. */
  defaults: ResolvedSettings;
  /** Schools after inheritance and overrides. Each counts.classes is the actual total. */
  schools: (Omit<SchoolConfig & ResolvedSettings, "courses"> & {
    /** Dated instructional responsibilities when planning teams or matching qualifications. */
    teachingAssignments?: TeachingAssignment[];
    /** Local school days in chronological order, with applicable bell times and breaks. */
    instructionalDays?: {
      /** ISO date within the school year. */
      date: string;
      /** Monday is 1 and Sunday is 7. */
      weekday: number;
      /** Rotation label when a cycle is configured. */
      cycleDay?: string;
      /** Effective ordered periods and breaks. */
      bells: NonNullable<SchoolConfig["bellSchedule"]>["bells"];
    }[];
    /** Courses and section allocations in generation order. */
    courses: ResolvedCourse[];
    /** Grade totals and positions for course-driven generation. */
    population?: Population;
  })[];
};

const base: ResolvedSettings = {
  counts: {
    students: 100,
    teachers: 10,
    admins: 2,
    parentsPerStudent: 2,
    courses: 6,
    classes: 12,
  },
  grades: ["09", "10", "11", "12"],
  collisionPolicy: "suffix",
  usernames: {},
  emails: {},
  domain: "example.edu",
};

function inheritTemplates(
  parent: z.infer<typeof templates>,
  input: z.infer<typeof templates> = {},
) {
  const result = { ...parent };
  for (const key of Object.keys(input) as (keyof typeof input)[]) {
    if (input[key] !== undefined) result[key] = input[key];
  }
  return result;
}

function inherit(
  parent: ResolvedSettings,
  input: z.infer<typeof settings> = {},
): ResolvedSettings {
  const courses = input.courses ?? parent.courses;
  const counts = { ...parent.counts };
  for (const key of Object.keys(counts) as (keyof typeof counts)[]) {
    counts[key] = input.counts?.[key] ?? counts[key];
  }
  if (courses) counts.courses = courses.length;
  return {
    counts,
    courses,
    bellSchedule: input.bellSchedule ?? parent.bellSchedule,
    periodsPerDay: input.periodsPerDay ?? parent.periodsPerDay,
    scheduleConflictPolicy: input.scheduleConflictPolicy ?? parent.scheduleConflictPolicy,
    ...(input.teacherWorkload || parent.teacherWorkload ? {
      teacherWorkload: { ...parent.teacherWorkload, ...input.teacherWorkload }
    } : {}),
    maxClassesPerTeacher: input.maxClassesPerTeacher ?? parent.maxClassesPerTeacher,
    qualificationPolicy: input.qualificationPolicy ?? parent.qualificationPolicy,
    staffing: input.staffing ?? (parent.staffing === "derived" && input.counts?.teachers !== undefined
      ? "explicit" : parent.staffing),
    teacherCapacityPolicy: input.teacherCapacityPolicy ?? parent.teacherCapacityPolicy,
    classSizePolicy: input.classSizePolicy ?? parent.classSizePolicy,
    maxClassSize: input.maxClassSize ?? parent.maxClassSize,
    coursesPerStudent: input.coursesPerStudent ?? parent.coursesPerStudent,
    terms: input.terms ?? parent.terms,
    grades: [...(input.grades ?? parent.grades)],
    collisionPolicy: input.collisionPolicy ?? parent.collisionPolicy,
    usernames: inheritTemplates(parent.usernames, input.usernames),
    emails: inheritTemplates(parent.emails, input.emails),
    domain: input.domain ?? parent.domain,
  };
}

export function checkOverrides(
  items: z.infer<typeof studentOverride>[] | undefined,
  count: number,
  grades: string[],
  path: string,
  diagnostics: GeneratorDiagnostic[],
) {
  const seen = new Set<number>();
  items?.forEach(({ index, grade }, i) => {
    const location = path + "[" + i + "]";
    if (index >= count || seen.has(index))
      diagnostics.push({
        severity: "error",
        path: location + ".index",
        code: index >= count ? "invalid_index" : "duplicate_index",
        message: "Choose a unique zero-based index within the requested count.",
      });
    seen.add(index);
    if (grade && !grades.includes(grade))
      diagnostics.push({
        severity: "error",
        path: location + ".grade",
        code: "invalid_grade",
        message: "Choose a grade offered at this school.",
      });
  });
}

/** Preview effective generation settings without generating any roster records. */
export function resolveConfig(
  input: unknown = {},
): Result<ResolvedDistrictConfig> {
  return resolveDistrict(input);
}

// Keep transient section membership out of the public preview and persisted settings.
export function resolveDistrict(input: unknown, schedules?: SchoolSchedule[]): Result<ResolvedDistrictConfig> {
  const parsed = prepareSettings(input, false);
  if (!parsed.valid) return parsed;
  const settings = parsed.data.scheduling;
  if (!settings || settings.level === "roster-only") return resolveAttempt(parsed.data, schedules);
  return searchPeriods(settings, schedules, (trial, choices) =>
    resolveAttempt(structuredClone(parsed.data), trial, choices));
}

function resolveAttempt(input: DistrictConfig, schedules?: SchoolSchedule[], choices?: PeriodChoices): Result<ResolvedDistrictConfig> {
  const { schools, defaults, ...config } = input;
  if (config.scheduling || defaults?.teacherWorkload || schools?.some(s => s.teacherWorkload) || config.sharedTeachers?.length || config.visitingStudents?.length) schedules ??= [];
  const diagnostics: GeneratorDiagnostic[] = [];
  const warnings: GeneratorDiagnostic[] = [];
  const year = resolveCalendar(config.calendar);
  checkCalendar(year, diagnostics);
  const termNames = new Set(year.terms.map((term) => term.title));
  function checkChoices(choices: string[] | undefined, path: string) {
    choices?.forEach((choice, index) => {
      if (!termNames.has(choice) || choices.indexOf(choice) !== index) {
        diagnostics.push({
          severity: "error",
          code: "invalid_term",
          path: path + "[" + index + "]",
          message: "Choose each listed calendar term at most once.",
        });
      }
    });
  }
  const catalog = new Map(config.courseCatalog?.map(entry => [entry.settingsId, entry]));
  function checkCourses(plan: z.infer<typeof settings>, path: string) {
    if (plan.staffing === "derived" && plan.counts?.teachers !== undefined) {
      diagnostics.push({ severity: "error", code: "conflicting_input", path: path + ".counts.teachers",
        message: "Choose either a fixed teacher count or derived staffing." });
    }
    // Expand on the parsed copy, retaining separate offering and catalog identities.
    plan.courses = plan.courses?.map(offering => {
      if (offering.catalogId === undefined) return offering;
      const { settingsId, ...definition } = catalog.get(offering.catalogId)!;
      return { ...definition, ...offering };
    });
    checkChoices(plan.terms, path + ".terms");
    plan.courses?.forEach((course, i) =>
      checkChoices(course.terms, path + ".courses[" + i + "].terms"),
    );
    const courses = plan.courses ?? defaults?.courses;
    if (
      courses &&
      plan.counts?.courses !== undefined &&
      plan.counts.courses !== courses.length
    ) {
      diagnostics.push({
        severity: "error",
        code: "conflicting_input",
        path: path + ".counts.courses",
        message: "The course count must match the supplied course list.",
      });
    }
  }
  for (const kind of Object.keys(config.idFormats ?? {}) as IdKind[]) {
    if (config.idPrefixes?.[kind])
      diagnostics.push({
        severity: "error",
        code: "conflicting_input",
        path: "idFormats." + kind,
        message:
          "Choose either an ID format or a prefix for this entity.",
      });
  }
  if (defaults) checkCourses(defaults, "defaults");
  const fixedIds = new Set([config.district?.sourcedId]);
  schools?.forEach((plan, index) => {
    checkCourses(plan, `schools[${index}]`);
    for (const kind of ["district", "schoolYear", "term"] as const) {
      if (plan.idFormats?.[kind])
        diagnostics.push({
          severity: "error",
          code: "conflicting_input",
          path: `schools[${index}].idFormats.${kind}`,
          message: "Configure this ID format at district level.",
        });
    }
    if (!plan.sourcedId) return;
    if (fixedIds.has(plan.sourcedId)) {
      diagnostics.push({
        severity: "error",
        code: "conflicting_input",
        path: `schools[${index}].sourcedId`,
        message: "Organization IDs must be unique.",
      });
    }
    fixedIds.add(plan.sourcedId);
  });
  const legacy = defaults?.counts?.parentsPerStudent !== undefined ||
    schools?.some(school => school.counts?.parentsPerStudent !== undefined || school.overrides?.parents?.length);
  const requested: FamilySettings = config.families ?? { mode: legacy ? "fixed" : "realistic" };
  const families = resolveFamilies(requested);
  const resolved = inherit(
    { ...base, terms: year.terms.length === 1 ? [...termNames] : undefined },
    defaults,
  );
  if (families.mode === "none") resolved.counts.parentsPerStudent = 0;
  const plans = schools!;
  shareQualifications(config, plans, diagnostics);
  const seed = config.seed ?? 42;
  const prepared = plans.map((plan, index) => {
    const effective = inherit(resolved, plan);
    const { counts, terms } = effective;
    const courses = planCourses(counts, effective.courses, terms, seed, plan.settingsId ?? index, effective.grades);
    const population = derivePopulation(plan, effective.grades, courses, seed, index, diagnostics);
    if (population) counts.students = population.studentGrades.length;
    return { plan, effective, courses, population };
  });
  reserveFamilies(families, plans, resolved, diagnostics, prepared.map(p => p.population?.studentGrades));
  applyPlacementLocks(plans, diagnostics);
  const visits = visitorSeats(config, prepared.map(({ plan, effective, courses, population }) =>
    ({ ...plan, ...effective, courses, population })), diagnostics);
  const effectiveSchools = prepared.map(({ plan, effective, courses, population }, index) => {
    const { counts, terms } = effective;
    if (families.mode === "none") counts.parentsPerStudent = 0;
    for (const group of [
      "students",
      "parents",
      "teachers",
      "admins",
    ] as const) {
      if (group === "teachers" && effective.staffing === "derived") continue;
      const count =
        group === "parents"
          ? (families.mode === "fixed" ? counts.students * counts.parentsPerStudent : 0)
          : counts[group];
      checkOverrides(
        plan.overrides?.[group],
        count,
        effective.grades,
        `schools[${index}].overrides.${group}`,
        diagnostics,
      );
    }
    if (!counts.courses && counts.classes) {
      diagnostics.push({
        severity: "error",
        code: "classes_without_courses",
        path: "schools[" + index + "].counts.classes",
        message:
          "Add at least one course to generate classes or set the class target to zero.",
      });
    }
    courses.forEach((course, i) => {
      const input = effective.courses?.[i];
      if (input?.grades && !course.grades?.length) {
        diagnostics.push({
          severity: "error", code: "invalid_grade", path: `schools[${index}].courses[${i}].grades`,
          message: "Choose at least one grade offered at this school."
        });
        return;
      }
      if (!input?.scedCode) return;
      if (!course.scedCode || !course.grades?.length || (input.title && input.title !== course.title) ||
        (!isOffering(input) && input.subjects && (input.subjects.length !== 1 || input.subjects[0] !== course.subjects[0]))) {
        diagnostics.push({
          severity: "error", code: "invalid_sced_course", path: `schools[${index}].courses[${i}].scedCode`,
          message: `Choose a SCED course matching the grades, title and subject for course ${i + 1}, or use a custom course.`
        });
      }
    });
    const school = {
      ...plan,
      ...effective,
      ...(population && { population }),
      courses,
      idFormats: { ...config.idFormats, ...plan.idFormats },
    };
    const visitors = visits[index]!;
    if (visitors.length) school.overrides = {
      ...plan.overrides, students: [...plan.overrides?.students ?? [], ...visitors]
    };
    const timetable = school.overrides?.teachers?.some(t => t.unavailable?.length) || !!school.bellSchedule || courses.some(c => c.meeting) || schedules !== undefined || (school.scheduleConflictPolicy ?? "add-periods") !== "add-periods";
    let students: SchoolSchedule["students"] = [];
    if (!diagnostics.length && (timetable || usesRequirements(school) || courses.some(c => c.keepCohorts || c.cohortSeats) || effective.maxClassSize !== undefined ||
      effective.coursesPerStudent !== undefined || plan.overrides?.students?.some(s => s.enrollments))) {
      const result = planEnrollments(school, config.seeds?.placements ?? seed, index);
      if (result.valid) {
        warnings.push(...result.diagnostics);
        students = result.data;
        applyCohorts(school, students, index, diagnostics);
      } else diagnostics.push(...result.diagnostics);
    }
    counts.classes = courses.reduce(
      (total, course) => total + course.sections,
      0,
    );
    if (!terms) {
      const missing = courses.findIndex(
        (course) => !course.terms && course.sections > 0,
      );
      if (missing >= 0) {
        diagnostics.push({
          severity: "error",
          code: "ambiguous_term",
          path:
            "schools[" +
            index +
            "]" +
            (!effective.courses ? "" : ".courses[" + missing + "]") +
            ".terms",
          message:
            "Select terms for scheduled classes when the calendar contains multiple terms.",
        });
      }
    }
    if (!diagnostics.length && timetable) {
      const result = planSchedule(school, students, year, config.seeds?.staffing ?? seed, index, config.scheduling, choices);
      if (result.valid) {
        warnings.push(...result.diagnostics);
        schedules?.push(result.data);
      }
      else diagnostics.push(...result.diagnostics);
    } else if (!diagnostics.length) {
      const result = planTeaching(school, config.seeds?.staffing ?? seed, index, true, year);
      if (result.valid) warnings.push(...result.diagnostics);
      else diagnostics.push(...result.diagnostics);
    }
    if (!diagnostics.length && school.staffing === "derived") {
      checkOverrides(plan.overrides?.teachers, counts.teachers, effective.grades,
        `schools[${index}].overrides.teachers`, diagnostics);
    }
    if (visitors.length) school.overrides = plan.overrides;
    return school;
  });
  if (!diagnostics.length && config.sharedTeachers?.length) checkSharing(config, effectiveSchools, schedules!, diagnostics);
  if (!diagnostics.length && config.scheduling?.level !== "roster-only" && config.visitingStudents?.length)
    checkVisits(config, effectiveSchools, schedules!, year, diagnostics, warnings);
  if (!diagnostics.length && schedules) checkWorkloads(config, effectiveSchools, schedules, diagnostics, warnings);
  function checkTemplates(
    school: ResolvedSettings,
    path: string,
    schoolAbbreviation?: string,
  ) {
    for (const field of ["emails", "usernames"] as const) {
      const preview = field === "emails" ? previewEmail : previewUsername;
      for (const [role, template] of Object.entries(school[field])) {
        const result = preview({
          template,
          firstName: "Alex",
          lastName: "Rivera",
          sourcedId: "001",
          role,
          schoolAbbreviation,
          districtAbbreviation: config.district?.abbreviation,
          domain: school.domain,
        });
        diagnostics.push(
          ...result.diagnostics.map((d) => ({
            ...d,
            path: `${path}.${field}.${role}`,
          })),
        );
      }
    }
  }
  // A default may refer to an abbreviation that is supplied only by individual schools.
  checkTemplates(resolved, "defaults", "MS");
  if (!diagnostics.length) {
    effectiveSchools.forEach((school, index) =>
      checkTemplates(school, `schools[${index}]`, school.abbreviation),
    );
  }
  for (const warning of warnings) {
    if (config.strictWarnings?.includes(warning.code)) warning.severity = "error";
  }
  diagnostics.push(...warnings);
  if (diagnostics.some(d => d.severity === "error")) return { valid: false, diagnostics };
  return {
    valid: true,
    diagnostics,
    data: {
      ...config,
      families,
      calendar: year,
      seed,
      defaults: resolved,
      schools: effectiveSchools,
    },
  };
}

export function invalidConfig(error: z.ZodError): Result<never> {
  const diagnostics: GeneratorDiagnostic[] = [];
  for (const issue of error.issues) {
    const path = issue.path
      .map((part, index) =>
        typeof part === "number"
          ? `[${part}]`
          : (index ? "." : "") + String(part),
      )
      .join("");
    if (issue.code === "unrecognized_keys") {
      for (const key of issue.keys) {
        diagnostics.push({
          severity: "error",
          code: "unknown_key",
          path: path ? path + "." + key : key,
          message: "Unknown generation setting.",
        });
      }
    } else {
      diagnostics.push({
        severity: "error",
        code: "invalid_value",
        path: path || "$",
        message: "Invalid generation setting.",
      });
    }
  }
  return { valid: false, diagnostics };
}

/** A district with persistent settings identities or diagnostics for invalid input. */
export type SettingsIdentityResult = Result<DistrictConfig>;

/** Give a copy of a legacy district persistent settings identities before editing it. */
export function identifySettings(input: DistrictConfig): SettingsIdentityResult {
  return prepareSettings(input, true);
}

function prepareSettings(input: unknown, migrate: boolean): SettingsIdentityResult {
  const parsed = district.safeParse(input);
  if (!parsed.success) return invalidConfig(parsed.error);
  const { schoolCount, schools, ...rest } = parsed.data;
  if (schoolCount !== undefined && schools !== undefined) {
    return {
      valid: false,
      diagnostics: [
        {
          severity: "error",
          code: "conflicting_input",
          path: "schoolCount",
          message: "Choose either schools or schoolCount.",
        },
      ],
    };
  }
  const plans: SchoolConfig[] = schools ?? Array.from({ length: schoolCount ?? 2 }, () => ({}));
  const data = { ...rest, schools: plans };
  const diagnostics: GeneratorDiagnostic[] = [];
  const ids = new Set<number>();
  data.courseCatalog?.forEach(({ settingsId }, i) => {
    if (ids.has(settingsId)) diagnostics.push({
      severity: "error", code: "conflicting_input", path: `courseCatalog[${i}].settingsId`,
      message: "Choose a unique catalog settings ID."
    });
    ids.add(settingsId);
  });
  function checkReferences(plan: SchoolConfig | undefined, path: string) {
    plan?.courses?.forEach(({ catalogId }, i) => {
      if (catalogId !== undefined && !ids.has(catalogId)) diagnostics.push({
        severity: "error", code: "unknown_catalog_entry", path: `${path}.courses[${i}].catalogId`,
        message: `Add catalog entry ${catalogId}, choose an existing entry or omit catalogId for a local course.`
      });
    });
  }
  checkReferences(data.defaults, "defaults");
  plans.forEach((plan, i) => checkReferences(plan, `schools[${i}]`));
  orderSettings(data, migrate, diagnostics);
  return diagnostics.length ? { valid: false, diagnostics } : { valid: true, diagnostics, data };
}
