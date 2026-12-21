import { time } from "./workload.js";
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

// Visitors have one primary identity even when they attend several hosts.
export function checkVisits(config: DistrictConfig, schools: School[], schedules: SchoolSchedule[],
  calendar: ResolvedDistrictConfig["calendar"], diagnostics: GeneratorDiagnostic[], warnings: GeneratorDiagnostic[]) {
  const byId = new Map(schools.map((school, i) => [school.settingsId, i]));
  const offsets = schools.map(s => s.counts.students);
  const days = schools.map(s => new Map(s.instructionalDays?.map(day => [day.date, day])));
  function lessons(s: number, student: number) {
    return schedules[s]!.students.flatMap((groups, c) => {
      const section = groups.findIndex(group => group.includes(student));
      const course = schools[s]!.courses[c]!;
      const period = course.sectionPeriods?.[section];
      if (!period) return [];
      const terms = calendar.terms.filter(term => course.terms?.includes(term.title));
      return [{ s, course, period, terms }];
    });
  }
  const seen = new Map<string, ReturnType<typeof lessons>>();
  for (const [i, visit] of (config.visitingStudents ?? []).entries()) {
    const path = `visitingStudents[${i}]`;
    const key = visit.schoolSettingsId + "/" + visit.index;
    const prior = seen.get(key) ?? lessons(byId.get(visit.schoolSettingsId)!, visit.index);
    const host = byId.get(visit.hostSchoolSettingsId)!;
    const added = lessons(host, offsets[host]!++);
    let unchecked = false;
    for (const a of prior) for (const b of added) {
      if (!a.terms.some(x => b.terms.some(y => x.startDate < y.endDate && y.startDate < x.endDate))) continue;
      const dates = b.course.meetingDates;
      const overlap = a.course.meetingDates && dates ? a.course.meetingDates.some(date => {
        if (!dates.includes(date)) return false;
        const first = time({ day: days[a.s]!.get(date)!, period: a.period });
        const second = time({ day: days[b.s]!.get(date)!, period: b.period });
        if (first && second) return first.start < second.end && second.start < first.end;
        unchecked = true;
        return a.period === b.period;
      }) : a.period === b.period;
      if (overlap) {
        diagnostics.push({ severity: "error", code: "schedule_conflict", path,
          message: `Choose separate periods for ${a.course.title} and ${b.course.title} for visiting student ${visit.index}.` });
        return;
      }
    }
    if (unchecked) warnings.push({ severity: "warning", code: "unchecked_schedule", path,
      message: "Compared period labels. Provide timed bells to verify clock times across campuses." });
    seen.set(key, prior.concat(added));
  }
}

// Qualifications describe the person, while assignments belong to each position.
export function shareQualifications(config: DistrictConfig, schools: NonNullable<DistrictConfig["schools"]>,
  diagnostics: GeneratorDiagnostic[]) {
  const byId = new Map(schools.map(s => [s.settingsId, s]));
  config.sharedTeachers?.forEach(({ home, hosts }, i) => {
    const positions = [home, ...hosts].map(({ schoolSettingsId, index }) => {
      const school = byId.get(schoolSettingsId);
      const teacher = school?.overrides?.teachers?.find(t => t.index === index);
      return { school, teacher, index };
    });
    const qualifications = positions.find(p => p.teacher?.qualifications)?.teacher?.qualifications;
    if (!qualifications) return;
    const key = (subjects: string[]) => JSON.stringify(subjects.map(s => s.trim().toLowerCase()).sort());
    for (const { school, teacher, index } of positions) {
      if (!school) continue;
      if (teacher?.qualifications && key(teacher.qualifications) !== key(qualifications)) {
        diagnostics.push({ severity: "error", code: "invalid_sharing", path: `sharedTeachers[${i}]`,
          message: "Choose the same qualifications for all positions held by this teacher." });
        return;
      }
      if (teacher) teacher.qualifications = qualifications;
      else {
        school.overrides ??= {};
        (school.overrides.teachers ??= []).push({ index, qualifications });
      }
    }
  });
}
