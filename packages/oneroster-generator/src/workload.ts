import { z } from "zod";
import type { DistrictConfig, GeneratorDiagnostic, ResolvedDistrictConfig } from "./config.js";
import type { SchoolSchedule } from "./timetable.js";

const limit = z.int().nonnegative().optional();
export const teacherWorkload = z.strictObject({
  maxPeriodsPerDay: limit,
  maxPeriodsPerCycle: limit,
  minPlanningPeriodsPerDay: limit,
  maxPreparations: limit
});

type School = ResolvedDistrictConfig["schools"][number];
type Position = { s: number; index: number };
type Day = NonNullable<School["instructionalDays"]>[number];
type Lesson = { index: number; school: School; day: Day; period: string };

export function unavailable(school: School, index: number, day: Day, period: string) {
  return school.overrides?.teachers?.find(t => t.index === index)?.unavailable?.some(rule =>
    (rule.period === undefined || String(rule.period) === period) &&
    (!rule.weekdays || rule.weekdays.includes(day.weekday)) &&
    (!rule.cycleDays || (day.cycleDay && rule.cycleDays.includes(day.cycleDay))));
}

function assignments(school: School, schedule: SchoolSchedule, index: number) {
  if (school.teachingAssignments) return school.teachingAssignments.filter(a => a.teacherIndex === index);
  return schedule.teachers.flatMap((sections, courseIndex) => sections.flatMap((teacher, sectionIndex) =>
    teacher === index ? [{ courseIndex, sectionIndex, beginDate: undefined, endDate: undefined }] : []));
}

export function time({ day, period }: Pick<Lesson, "day" | "period">) {
  const bell = day.bells.find(b => "period" in b && String(b.period) === period);
  const minutes = (clock: string) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3));
  return bell?.start && bell.end ? { start: minutes(bell.start), end: minutes(bell.end) } : undefined;
}

// Count a reachable sequence of free bells without counting overlapping
// planning periods twice when two campuses use different clocks.
function planningPeriods(lessons: Lesson[], travel: number) {
  const campuses = new Map(lessons.map(l => [l.school, l]));
  const free: Lesson[] = [];
  for (const lesson of campuses.values()) {
    const { school, index, day } = lesson;
    for (const bell of day.bells) {
      if (!("period" in bell)) continue;
      const period = String(bell.period);
      if (unavailable(school, index, day, period) ||
          lessons.some(l => l.school === school && l.period === period)) continue;
      free.push({ ...lesson, period });
    }
  }
  if (campuses.size === 1) return free.length;
  const reachable = (a: Lesson, b: Lesson) => time(a)!.end + (a.school === b.school ? 0 : travel) <= time(b)!.start;
  if ([...lessons, ...free].some(l => !time(l))) return undefined;
  const options = free.filter(a => lessons.every(b => reachable(a, b) || reachable(b, a)))
    .sort((a, b) => time(a)!.end - time(b)!.end);
  const longest: number[] = [];
  for (const [i, candidate] of options.entries()) {
    let count = 1;
    for (let j = 0; j < i; j++) {
      if (reachable(options[j]!, candidate)) count = Math.max(count, longest[j]! + 1);
    }
    longest.push(count);
  }
  return Math.max(0, ...longest);
}

export function checkWorkloads(config: DistrictConfig, schools: School[], schedules: SchoolSchedule[],
  diagnostics: GeneratorDiagnostic[], warnings: GeneratorDiagnostic[]) {
  const byId = new Map(schools.map((school, s) => [school.settingsId, s]));
  const shared = new Set<string>();
  function check(positions: Position[], path: string, travel?: number) {
    const days = new Map<string, Lesson[]>();
    let unchecked = false;
    const campuses = new Set<School>();
    const preparations = new Set<string>();
    const sections = new Set<string>();
    for (const { s, index } of positions) {
      const school = schools[s]!;
      const calendar = new Map(school.instructionalDays?.map(day => [day.date, day]));
      for (const { courseIndex, sectionIndex, beginDate, endDate } of assignments(school, schedules[s]!, index)) {
        const course = school.courses[courseIndex]!;
        sections.add([s, courseIndex, sectionIndex].join("/"));
        preparations.add(course.catalogId === undefined ? course.title : "catalog:" + course.catalogId);
        if (course.scheduled === false) continue;
        campuses.add(school);
        if (!course.meetingDates) unchecked = true;
        for (const date of course.meetingDates ?? []) {
          if ((beginDate && date < beginDate) || (endDate && date >= endDate)) continue;
          const lessons = days.get(date) ?? [];
          lessons.push({ school, index, day: calendar.get(date)!, period: course.sectionPeriods![sectionIndex]! });
          days.set(date, lessons);
        }
      }
    }
    function fail(message: string) {
      diagnostics.push({ severity: "error", path, code: "teacher_workload", message });
    }
    for (const { s } of positions) {
      const school = schools[s]!;
      if (positions.length > 1 && school.teacherCapacityPolicy !== "overload" && sections.size > (school.maxClassesPerTeacher ?? Infinity)) {
        return fail(`Reduce the shared teacher's ${sections.size} sections to ${school.maxClassesPerTeacher}.`);
      }
      const rules = school.teacherWorkload;
      if (!rules) continue;
      if (preparations.size > (rules.maxPreparations ?? Infinity)) {
        return fail(`Reduce ${preparations.size} distinct preparations to ${rules.maxPreparations}.`);
      }
      if (unchecked && (rules.maxPeriodsPerDay !== undefined || rules.maxPeriodsPerCycle !== undefined || rules.minPlanningPeriodsPerDay)) {
        warnings.push({ severity: "warning", path, code: "unchecked_workload",
          message: "Supply bell schedules to check instructional periods and planning time." });
      }
      const cycles = new Map<number, number>();
      const length = school.bellSchedule?.cycle?.length;
      const starts = length && school.instructionalDays ? school.instructionalDays.filter((_, i) => i % length === 0) : [];
      for (const [date, lessons] of days) {
        if (lessons.length > (rules.maxPeriodsPerDay ?? Infinity)) {
          return fail(`Reduce ${lessons.length} periods on ${date} to ${rules.maxPeriodsPerDay}.`);
        }
        const day = lessons[0]!.day;
        if (rules.minPlanningPeriodsPerDay) {
          const count = planningPeriods(lessons, travel ?? 0);
          if (count === undefined) unchecked = true;
          else if (count < rules.minPlanningPeriodsPerDay) {
            return fail(`Reserve ${rules.minPlanningPeriodsPerDay} planning periods on ${date}.`);
          }
        }
        // A rotation advances only on instructional days. Otherwise use Monday-based weeks.
        const cycle = length ? starts.filter(d => d.date <= date).length
          : Date.parse(date) / 86400000 - day.weekday;
        const total = (cycles.get(cycle) ?? 0) + lessons.length;
        if (total > (rules.maxPeriodsPerCycle ?? Infinity)) {
          return fail(`Reduce the cycle containing ${date} to ${rules.maxPeriodsPerCycle} periods.`);
        }
        cycles.set(cycle, total);
      }
    }
    if (campuses.size < 2) return;
    for (const [date, lessons] of days) {
      for (const [i, lesson] of lessons.entries()) {
        for (const other of lessons.slice(i + 1)) {
          if (lesson.school === other.school) continue;
          if (travel !== undefined) {
            const a = time(lesson);
            const b = time(other);
            if (!a || !b) {
              unchecked = true;
              continue;
            }
            if (a.end + travel <= b.start || b.end + travel <= a.start) continue;
          }
          diagnostics.push({ severity: "error", path, code: "teacher_travel",
            message: travel === undefined ? `Schedule this teacher at one school on ${date} or allow same-day travel.`
              : `Leave at least ${travel} minutes between schools on ${date}.` });
          return;
        }
      }
    }
    if (unchecked && campuses.size > 1) warnings.push({ severity: "warning", path, code: "unchecked_travel",
      message: "Supply meeting dates and timed bells to check shared teacher travel." });
  }
  config.sharedTeachers?.forEach(({ home, hosts, sameDayTravelMinutes }, i) => {
    const positions = [home, ...hosts].map(({ schoolSettingsId, index }) => {
      const s = byId.get(schoolSettingsId)!;
      shared.add(s + "/" + index);
      return { s, index };
    });
    check(positions, `sharedTeachers[${i}]`, sameDayTravelMinutes);
  });
  schools.forEach((school, s) => {
    if (!school.teacherWorkload) return;
    for (let index = 0; index < school.counts.teachers; index++) {
      if (!shared.has(s + "/" + index)) check([{ s, index }], `schools[${s}].teacherWorkload`);
    }
  });
}
