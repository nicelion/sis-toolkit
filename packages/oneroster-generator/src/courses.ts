import { generateMersenne32Randomizer } from "@faker-js/faker";
import { getSubjectArea } from "@nicelion/sced-utils";
import { listCourses } from "@nicelion/sced-utils/courses/all";
import { courseGrades, gradeKey } from "./course-grades.js";
import type { SchoolConfig } from "./config.js";

/** A planned course at a school after inheritance and section allocation. */
export interface ResolvedCourse {
  /** Persistent identity within the school. */
  settingsId?: number;
  /** Supplied title or deterministic fallback. */
  title: string;
  /** Subject names copied to the course and all its classes. */
  subjects: string[];
  /** Five-digit SCED course code when a catalog course was selected. */
  scedCode?: string;
  /** Offered grades eligible for this SCED course. Local courses use all school grades. */
  grades?: string[];
  /** Names of the selected calendar terms. Unscheduled courses may omit terms. */
  terms?: string[];
  /** Number of classes to generate for this course. */
  sections: number;
}

export function allocatedSections(classes: number, courses: number, index: number) {
  return Math.floor(classes / courses) + Number(index < classes % courses);
}

// A comma separates OneRoster list entries, even inside a quoted CSV field.
const catalog = listCourses().map(course => ({
  ...course, subject: getSubjectArea(course.code)!.name.replaceAll(",", ""),
  eligible: courseGrades(course)
}));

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

export function planCourses(counts: { classes: number; courses: number }, courses: SchoolConfig["courses"],
  terms: string[] | undefined, seed: number, schoolIndex: number, grades: string[] | undefined): ResolvedCourse[] {
  const reserved = new Set(courses?.flatMap(course => course.scedCode ? [course.scedCode] : []));
  const pick = coursePicker(seed, schoolIndex, grades, reserved);
  return Array.from({ length: counts.courses }, (_, index) => {
    const course = courses?.[index];
    const supplied = course?.title?.trim() ? course.title : undefined;
    const selected = course?.scedCode ? byCode.get(course.scedCode) : supplied ? undefined : pick(course?.subjects);
    const eligible = selected && grades?.filter(g => selected.eligible.includes(gradeKey(g)));
    const title = selected?.title ?? supplied ?? "Course " + (index + 1);
    return {
      ...(course?.settingsId !== undefined && { settingsId: course.settingsId }),
      title,
      ...(selected && { scedCode: selected.code }),
      ...(eligible && { grades: !eligible.length && course?.scedCode && course.allowGradeMismatch ? grades : eligible }),
      subjects: selected ? [selected.subject] : course?.subjects ?? (title.includes(",") ? [] : [title]),
      terms: course?.terms ?? terms,
      sections: course?.sections ?? allocatedSections(counts.classes, counts.courses, index)
    };
  });
}
