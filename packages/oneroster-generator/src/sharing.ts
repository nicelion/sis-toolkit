import { z } from "zod";
import type { DistrictConfig, GeneratorDiagnostic, ResolvedDistrictConfig } from "./config.js";
import type { SchoolSchedule } from "./timetable.js";

const index = z.int().nonnegative();
const position = z.strictObject({ schoolSettingsId: index, index });
export const sharedTeachers = z.array(z.strictObject({
  home: position,
  hosts: z.array(position).min(1),
  scope: z.union([z.literal("district"), z.array(index).min(2)]),
  sameDayTravelMinutes: z.int().nonnegative().optional(),
  allowCore: z.boolean().optional()
}));

type School = ResolvedDistrictConfig["schools"][number];
export function teacherLinks(config: DistrictConfig, schools: School[]) {
  const byId = new Map(schools.map((s, i) => [s.settingsId, i]));
  return (config.sharedTeachers ?? []).flatMap(({ home, hosts }) => hosts.map(host => ({
    home: byId.get(home.schoolSettingsId)!, teacher: home.index,
    host: byId.get(host.schoolSettingsId)!, slot: host.index
  })));
}

export function checkSharing(config: DistrictConfig, schools: School[], schedules: SchoolSchedule[],
  diagnostics: GeneratorDiagnostic[]) {
  const byId = new Map(schools.map((s, i) => [s.settingsId, i]));
  const used = new Set<string>();
  config.sharedTeachers?.forEach(({ home, hosts, scope, allowCore }, i) => {
    function fail(message: string) {
      diagnostics.push({ severity: "error", code: "invalid_sharing", path: `sharedTeachers[${i}]`, message });
    }
    if (scope !== "district" && scope.some(id => !byId.has(id))) return fail("Choose schools in this district.");
    const locations = new Set<number>();
    for (const { schoolSettingsId, index } of [home, ...hosts]) {
      const s = byId.get(schoolSettingsId);
      if (s === undefined || locations.has(s) || (scope !== "district" && !scope.includes(schoolSettingsId))) {
        return fail("Choose distinct schools within the teacher's permitted scope.");
      }
      const school = schools[s]!;
      const key = s + "/" + index;
      if (used.has(key) || index >= school.counts.teachers) return fail("Choose an existing teacher position only once.");
      used.add(key);
      if (locations.size) {
        const person = school.overrides?.teachers?.find(t => t.index === index);
        if (person && (person.sourcedId || person.username || person.email || person.givenName || person.familyName)) {
          return fail("Set the shared teacher's identity at the home school only.");
        }
      }
      locations.add(s);
      if (!allowCore && school.courses.some((course, c) => {
        const category = course.instructionalCategory ?? (course.keepCohorts ? "classroom-core" : "");
        return /(^|-)core$/i.test(category) && (schedules[s]!.teachers[c]!.includes(index) ||
          school.teachingAssignments?.some(a => a.courseIndex === c && a.teacherIndex === index));
      })) return fail("Keep core teaching at one school or explicitly allow core sharing.");
    }
  });
}

export const visitingStudents = z.array(position.extend({
  hostSchoolSettingsId: index,
  enrollments: z.array(z.strictObject({ courseSettingsId: index, sectionIndex: index })).min(1)
}));

type Source = Pick<School, "grades" | "counts" | "population" | "overrides" | "settingsId" | "courses">;

// Host indexes follow the resident population. They participate in seat and
// timetable constraints, but never in headcount, family grouping or local loads.
export function visitorSeats(config: DistrictConfig, schools: Source[], diagnostics: GeneratorDiagnostic[]) {
  const byId = new Map(schools.map(s => [s.settingsId, s]));
  const seats = schools.map(() => [] as NonNullable<NonNullable<School["overrides"]>["students"]>);
  const seen = new Set<string>();
  config.visitingStudents?.forEach(({ schoolSettingsId, index, hostSchoolSettingsId, enrollments }, i) => {
    const source = byId.get(schoolSettingsId);
    const host = byId.get(hostSchoolSettingsId);
    const key = [schoolSettingsId, index, hostSchoolSettingsId].join("/");
    function fail(message: string) {
      diagnostics.push({ severity: "error", code: "invalid_visit", path: `visitingStudents[${i}]`, message });
    }
    if (!source || index >= source.counts.students || !host || host === source || seen.has(key)) {
      return fail("Choose one visit per primary student and distinct host school.");
    }
    seen.add(key);
    const grade = source.population?.studentGrades[index] ?? source.overrides?.students?.find(o => o.index === index)?.grade
      ?? source.grades[index % source.grades.length]!;
    if (!host.grades.includes(grade)) return fail("Choose a school offering the student's grade.");
    const visitors = seats[schools.indexOf(host)]!;
    visitors.push({ grade, index: host.counts.students + visitors.length,
      enrollments: enrollments.map(e => ({ ...e, courseIndex: host.courses.findIndex(c => c.settingsId === e.courseSettingsId) })) });
  });
  return seats;
}
