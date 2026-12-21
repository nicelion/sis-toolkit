import { generateMersenne32Randomizer } from "@faker-js/faker";
import { getSubjectArea } from "@nicelion/sced-utils";
import { listCourses } from "@nicelion/sced-utils/courses/all";
import { courseGrades, gradeKey } from "./course-grades.js";
import type { SchoolConfig } from "./config.js";

/** A planned course at a school after inheritance and section allocation. */
export interface ResolvedCourse {
  /** Reserve time for each section unless false. */
  scheduled?: boolean;
  /** Include sections in staffing demand unless false. */
  requiresTeacher?: boolean;
  /** Include the offering in generated file sets unless false. */
  includeInExport?: boolean;
  /** Count this offering toward the academic load unless false. */
  countsTowardLoad?: boolean;
  /** Optional offering-wide recurrence and fixed period. */
  meeting?: NonNullable<SchoolConfig["courses"]>[number]["meeting"];
  /** Instructional dates when bells are configured. */
  meetingDates?: string[];
  /** Assigned period label for each section when scheduling is explicit or bells are configured. */
  sectionPeriods?: string[];
  /** Persistent identity within the school. */
  settingsId?: number;
  /** District catalog settings ID, omitted for local courses. */
  catalogId?: number;
  /** Purpose of instruction at this school, independent of subject. */
  instructionalCategory?: string;
  /** Supplied title or deterministic fallback. */
  title: string;
  /** Subject names copied to the course and all its classes. */
  subjects: string[];
  /** Five-digit SCED course code when a catalog course was selected. */
  scedCode?: string;
  /** Eligible school grades. Omission allows all school grades. */
  grades?: string[];
  /** Names of the selected calendar terms. Unscheduled courses may omit terms. */
  terms?: string[];
  /** Number of classes to generate for this course. */
  sections: number;
  /** Relative grade preferences among eligible students. Omitted weights default to one. */
  gradeWeights?: Record<string, number>;
  /** Number of seats assigned to each grade in a mixed-grade offering. */
  gradeAllocations?: Record<string, number>;
  /** Exact seats by cohort ID for each section, in section order. */
  cohortSeats?: Record<string, number>[];
  /** Keep each eligible classroom together in its own section. */
  keepCohorts?: boolean;
  /** Section sizes used to establish a course-driven population. */
  classSize?: NonNullable<SchoolConfig["courses"]>[number]["classSize"];
}

export function allocatedSections(classes: number, courses: number, index: number) {
  return Math.floor(classes / courses) + Number(index < classes % courses);
}

// A comma separates OneRoster list entries, even inside a quoted CSV field.
const catalog = listCourses().map(course => ({
  ...course, subject: getSubjectArea(course.code)!.name.replaceAll(",", ""),
  eligible: courseGrades(course)
}));

const byTitle = new Map(catalog.map(course => [course.title.toLowerCase(), course]));
const byCode = new Map(catalog.map(course => [course.code, course]));

/** SCED definitions with OneRoster-safe subject names, optionally limited to offered grades. */
export function listScedCourses(grades?: readonly string[]): {
  /** Five-digit SCED identifier. */
  code: string;
  /** Title from the SCED catalog. */
  title: string;
  /** Subject area without CSV list separators. */
  subject: string;
}[] {
  const keys = grades?.map(gradeKey);
  return catalog.filter(c => !keys || keys.some(key => c.eligible.includes(key)))
    .map(({ code, title, subject }) => ({ code, title, subject }));
}

function coursePicker(seed: number, schoolIndex: number, grades: string[] | undefined, reserved: Set<string>) {
  // An omitted grade list is reserved for checking pre-filter snapshot settings.
  const keys = grades ? [...new Set(grades.map(gradeKey))] : [];
  const available = grades ? catalog.filter(c => keys.some(g => c.eligible.includes(g))) : catalog;
  function candidates(subject: string) {
    const pool = subject ? available.filter(c => c.subject === subject) : available;
    const targets = keys.map(key => {
      const matches = pool.filter(c => c.eligible.includes(key));
      // Only English has one exact title per high school grade. Keep the broader selection there.
      const specific = ["09", "10", "11", "12"].includes(key) ? [] : matches.filter(c => c.eligible.length === 1);
      return { matches, specific };
    }).filter(choice => choice.matches.length);
    return { pool, targets };
  }

  const pools = new Map<string, ReturnType<typeof candidates>>();
  const used = new Set(available.filter(c => reserved.has(c.code)).map(c => c.code));
  const random = generateMersenne32Randomizer();
  random.seed([seed, schoolIndex]);
  let nextGrade = 0;

  function draw(pool: typeof catalog, allowRepeat = false) {
    if (!pool.length) return;
    const offset = Math.floor(random.next() * pool.length);
    for (let step = 0; step < pool.length; step++) {
      const entry = pool[(offset + step) % pool.length]!;
      if (used.has(entry.code)) continue;
      used.add(entry.code);
      return entry;
    }
    if (allowRepeat) return pool[offset];
  }

  return (subjects?: string[]) => {
    if (subjects && subjects.length > 1) return;
    const subject = subjects?.[0]?.replaceAll(",", "") ?? "";
    const choices = pools.get(subject) ?? candidates(subject);
    pools.set(subject, choices);
    const { pool, targets } = choices;
    if (!pool.length) return;
    if (used.size === available.length) used.clear();
    if (!grades) return draw(pool, true);
    // Rotate through offered grades so the larger high school catalog cannot crowd out younger grades.
    const { matches, specific } = targets[nextGrade++ % targets.length]!;
    return draw(specific) ?? draw(matches) ?? draw(pool) ?? draw(matches, true);
  };
}

// Legacy courses keep strict SCED matching and custom titles remain local.
export function isOffering(course: NonNullable<SchoolConfig["courses"]>[number]) {
  return course.catalogId !== undefined || course.instructionalCategory !== undefined || course.grades !== undefined;
}

export function planCourses(counts: { classes: number; courses: number }, courses: SchoolConfig["courses"],
  terms: string[] | undefined, seed: number, schoolIndex: number, grades: string[] | undefined): ResolvedCourse[] {
  const reserved = new Set(courses?.flatMap(course => course.scedCode ? [course.scedCode] : []));
  const pick = coursePicker(seed, schoolIndex, grades, reserved);
  return Array.from({ length: counts.courses }, (_, index) => {
    const course = courses?.[index];
    const supplied = course?.title?.trim() ? course.title : undefined;
    const offering = course && isOffering(course);
    const suggested = offering && !course.scedCode && supplied ? byTitle.get(supplied.trim().toLowerCase()) : undefined;
    const selected = course?.scedCode ? byCode.get(course.scedCode) : supplied ? suggested : pick(course?.subjects);
    const keys = course?.grades?.map(gradeKey) ?? selected?.eligible;
    const eligible = keys && grades?.filter(g => keys.includes(gradeKey(g)));
    const useSchoolGrades = !eligible?.length && !course?.grades &&
      (suggested || (course?.scedCode && course.allowGradeMismatch));
    const title = (offering && supplied) || (selected?.title ?? supplied ?? "Course " + (index + 1));
    const subjects = selected && !(offering && course?.subjects) ? [selected.subject] : course?.subjects;
    return {
      ...(course?.scheduled !== undefined && { scheduled: course.scheduled }),
      ...(course?.requiresTeacher !== undefined && { requiresTeacher: course.requiresTeacher }),
      ...(course?.includeInExport !== undefined && { includeInExport: course.includeInExport }),
      ...(course?.countsTowardLoad !== undefined && { countsTowardLoad: course.countsTowardLoad }),
      ...(course?.meeting && { meeting: course.meeting }),
      ...(course?.settingsId !== undefined && { settingsId: course.settingsId }),
      ...(course?.catalogId !== undefined && { catalogId: course.catalogId }),
      ...(course?.instructionalCategory && { instructionalCategory: course.instructionalCategory }),
      title,
      ...(selected && { scedCode: selected.code }),
      ...(eligible && { grades: useSchoolGrades ? grades : eligible }),
      subjects: subjects ?? (title.includes(",") ? [] : [title]),
      terms: course?.terms ?? terms,
      ...(course?.gradeWeights && { gradeWeights: course.gradeWeights }),
      ...(course?.gradeAllocations && { gradeAllocations: course.gradeAllocations }),
      ...(course?.cohortSeats && { cohortSeats: course.cohortSeats }),
      ...(course?.keepCohorts && { keepCohorts: true }),
      ...(course?.classSize && { classSize: course.classSize }),
      sections: course?.sections ?? allocatedSections(counts.classes, counts.courses, index)
    };
  });
}
