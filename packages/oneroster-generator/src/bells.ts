import { z } from "zod";
import type { ResolvedDistrictConfig, Result } from "./config.js";

const name = z.string().trim().min(1);
const period = z.union([name.regex(/^[^,]+$/), z.int().positive()]);
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const clock = { start: time.optional(), end: time.optional() };
const bells = z.array(z.union([
  z.strictObject({ period, ...clock }),
  z.strictObject({ break: name, ...clock })
])).min(1);
const weekday = z.int().min(1).max(7);
export const bellSchedule = z.strictObject({
  bells,
  cycle: z.array(name).min(1).optional(),
  weekdays: z.array(weekday).min(1).optional(),
  closedDates: z.array(z.iso.date()).optional(),
  overrides: z.array(z.strictObject({
    weekday: weekday.optional(), cycleDay: name.optional(), bells
  })).optional()
});
export const meeting = z.strictObject({
  /** Eligible weekdays from Monday (1) through Sunday (7). */
  weekdays: z.array(weekday).min(1).optional(),
  /** Eligible rotation days named in the school's bell schedule. */
  cycleDays: z.array(name).min(1).optional(),
  /** Required instructional period in the school's bell schedule. */
  period: period.optional()
});

type School = ResolvedDistrictConfig["schools"][number];
type Calendar = ResolvedDistrictConfig["calendar"];
type Day = NonNullable<School["instructionalDays"]>[number] & { periods: Set<string> };

export function planBells(school: School, calendar: Calendar, index: number):
  Result<{ labels: string[]; available: number[][]; dates: Set<string>[] }> {
  const schedule = school.bellSchedule;
  const invalid = (path: string, message: string): Result<never> => ({
    valid: false, diagnostics: [{ code: "invalid_calendar", severity: "error", path: `schools[${index}].${path}`, message }]
  });
  if (!schedule) return invalid("bellSchedule", "Define the bells for scheduled meetings.");
  const { cycle = [], weekdays = [1, 2, 3, 4, 5], closedDates = [], overrides = [] } = schedule;
  const labels = schedule.bells.flatMap(b => "period" in b ? [String(b.period)] : []);
  function unique(values: (string | number)[]) {
    return new Set(values).size === values.length;
  }
  if (!unique(cycle) || !unique(weekdays) || !unique(closedDates) ||
      closedDates.some(date => date < calendar.startDate || date >= calendar.endDate)) {
    return invalid("bellSchedule", "Use unique instructional days and closures within the school year.");
  }
  if (!labels.length || (school.periodsPerDay !== undefined && school.periodsPerDay !== labels.length)) {
    return invalid("bellSchedule.bells", "List one bell for each instructional period.");
  }
  for (const [i, list] of [schedule.bells, ...overrides.map(o => o.bells)].entries()) {
    const path = i ? `bellSchedule.overrides[${i - 1}]` : "bellSchedule";
    const override = overrides[i - 1];
    if (override && ((!override.weekday && !override.cycleDay) ||
      (override.weekday && !weekdays.includes(override.weekday)) ||
      (override.cycleDay && !cycle.includes(override.cycleDay)))) {
      return invalid(path, "Select an instructional weekday or cycle day for each override.");
    }
    let previous = "";
    const seen = new Set<string>();
    for (const bell of list) {
      if (bell.start !== undefined || bell.end !== undefined) {
        if (!bell.start || !bell.end || bell.start < previous || bell.start >= bell.end) {
          return invalid(path + ".bells", "Give timed periods and breaks ordered, nonoverlapping start and end times.");
        }
        previous = bell.end;
      }
      if ("period" in bell) {
        const label = String(bell.period);
        if (seen.has(label) || !labels.includes(label)) {
          return invalid(path + ".bells", "Use each defined period at most once per day.");
        }
        seen.add(label);
      }
    }
  }
  const days: Day[] = [];
  // Count instructional days from the school year boundary, across term changes.
  const cursor = new Date(calendar.startDate);
  const end = new Date(calendar.endDate);
  if (end.getTime() - cursor.getTime() > 366 * 86400000) {
    return invalid("bellSchedule", "Schedule instructional days within one school year.");
  }
  while (cursor < end) {
    const date = cursor.toISOString().slice(0, 10);
    const weekday = cursor.getUTCDay() || 7;
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    if (!weekdays.includes(weekday) || closedDates.includes(date)) continue;
    const cycleDay = cycle.length ? cycle[days.length % cycle.length] : undefined;
    const matches = overrides.filter(o => (!o.weekday || o.weekday === weekday) && (!o.cycleDay || o.cycleDay === cycleDay));
    if (matches.length > 1) return invalid("bellSchedule.overrides", "Choose one bell schedule per instructional day.");
    const bells = matches[0]?.bells ?? schedule.bells;
    const periods = new Set(bells.flatMap(b => "period" in b ? [String(b.period)] : []));
    days.push({ date, weekday, cycleDay, periods, bells });
  }
  school.instructionalDays = days.map(({ periods, ...day }) => day);
  const dates: Set<string>[] = [];
  const available: number[][] = [];
  for (const [i, course] of school.courses.entries()) {
    if (course.scheduled === false) {
      if (course.meeting) return invalid(`courses[${i}].meeting`, "Remove the meeting or schedule this course.");
      dates.push(new Set());
      available.push([]);
      continue;
    }
    const rule = course.meeting;
    if (rule?.cycleDays?.some(day => !cycle.includes(day)) ||
        rule?.weekdays?.some(day => !weekdays.includes(day)) ||
        (rule?.period !== undefined && !labels.includes(String(rule.period)))) {
      return invalid(`courses[${i}].meeting`, "Choose only defined periods, weekdays and cycle days.");
    }
    const terms = calendar.terms.filter(term => course.terms?.includes(term.title));
    const selected = days.filter(day =>
      (!rule?.weekdays || rule.weekdays.includes(day.weekday)) &&
      (!rule?.cycleDays || (day.cycleDay && rule.cycleDays.includes(day.cycleDay))) &&
      terms.some(term => term.startDate <= day.date && day.date < term.endDate));
    const slots = labels.flatMap((label, slot) =>
      (rule?.period === undefined || String(rule.period) === label) &&
      selected.every(day => day.periods.has(label)) ? [slot + 1] : []);
    if (course.sections && (!slots.length || !selected.length)) {
      return invalid(`courses[${i}].meeting`, "Choose instructional days and a period available on every meeting date.");
    }
    course.meetingDates = selected.map(day => day.date);
    dates.push(new Set(course.meetingDates));
    available.push(slots);
  }
  return { valid: true, data: { labels, dates, available }, diagnostics: [] };
}
