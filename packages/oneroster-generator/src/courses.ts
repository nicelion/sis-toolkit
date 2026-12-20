import { generateMersenne32Randomizer } from "@faker-js/faker";
import { getSubjectArea } from "@nicelion/sced-utils";
import { listCourses } from "@nicelion/sced-utils/courses/all";
import type { SchoolConfig } from "./config.js";

/** A planned course at a school after inheritance and section allocation. */
export interface ResolvedCourse {
  /** Supplied title or deterministic fallback. */
  title: string;
  /** Subject names copied to the course and all its classes. */
  subjects: string[];
  /** Five-digit SCED course code when a catalog course was selected. */
  scedCode?: string;
  /** Names of the selected calendar terms. Unscheduled courses may omit terms. */
  terms?: string[];
  /** Number of classes to generate for this course. */
  sections: number;
}

export function allocatedSections(classes: number, courses: number, index: number) {
  return Math.floor(classes / courses) + Number(index < classes % courses);
}

// A comma separates OneRoster list entries, even inside a quoted CSV field.
const catalog = listCourses().map(({ code, title }) => ({
  code, title, subject: getSubjectArea(code)!.name.replaceAll(",", "")
}));

const bySubject = new Map<string, typeof catalog>();
for (const entry of catalog) {
  const choices = bySubject.get(entry.subject) ?? [];
  choices.push(entry);
  bySubject.set(entry.subject, choices);
}

function coursePicker(seed: number, schoolIndex: number) {
  // Keep course selection independent of the stream used for people and addresses.
  const random = generateMersenne32Randomizer();
  random.seed([seed, schoolIndex]);
  const used = new Set<string>();
  return (subjects?: string[]) => {
    if (subjects && subjects.length > 1) return;
    const subject = subjects?.[0]?.replaceAll(",", "");
    const pool = subject ? bySubject.get(subject) : catalog;
    if (!pool) return;
    if (used.size === catalog.length) used.clear();
    const offset = Math.floor(random.next() * pool.length);
    for (let step = 0; step < pool.length; step++) {
      const entry = pool[(offset + step) % pool.length]!;
      if (used.has(entry.code)) continue;
      used.add(entry.code);
      return entry;
    }
    return pool[offset];
  };
}

export function planCourses(counts: { classes: number; courses: number }, courses: SchoolConfig["courses"],
  terms: string[] | undefined, seed: number, schoolIndex: number): ResolvedCourse[] {
  const pick = coursePicker(seed, schoolIndex);
  return Array.from({ length: counts.courses }, (_, index) => {
    const course = courses?.[index];
    const supplied = course?.title?.trim() ? course.title : undefined;
    const selected = supplied ? undefined : pick(course?.subjects);
    const title = supplied ?? selected?.title ?? "Course " + (index + 1);
    return {
      title,
      ...(selected && { scedCode: selected.code }),
      subjects: selected ? [selected.subject] : course?.subjects ?? (title.includes(",") ? [] : [title]),
      terms: course?.terms ?? terms,
      sections: course?.sections ?? allocatedSections(counts.classes, counts.courses, index)
    };
  });
}
