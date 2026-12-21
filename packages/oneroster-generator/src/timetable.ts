import { unavailable } from "./workload.js";
import { groupAssignments } from "./responsibilities.js";
import { usesRequirements } from "./requirements.js";
import { planBells } from "./bells.js";
import type { ResolvedDistrictConfig, Result } from "./config.js";
import type { EnrollmentPlan } from "./enrollments.js";
import { planTeaching, type TeachingPlan } from "./teaching.js";

type School = ResolvedDistrictConfig["schools"][number];
type Calendar = ResolvedDistrictConfig["calendar"];

export interface SchoolSchedule {
  students: EnrollmentPlan;
  teachers: TeachingPlan;
  periods: number[][];
}

// Match students to available seats. Move an earlier placement along a chain of
// alternatives if necessary. A pinned student can only use the requested section.
function matchSections(
  original: number[][], periods: number[], busy: Map<number, Set<number>>,
  pinned: Set<number>, explicit: Set<number>, capacity: number
) {
  const groups = original.map(() => new Set<number>());
  const choices = new Map<number, number[]>();
  for (const [s, members] of original.entries()) {
    for (const student of members) {
      const candidates = pinned.has(student) ? [s] : [s, ...Array.from(periods.keys()).filter(i => i !== s)];
      choices.set(student, candidates.filter(i => !busy.get(student)?.has(periods[i]!)));
    }
  }
  const order = [...choices.keys()].sort((a, b) =>
    Number(explicit.has(b)) - Number(explicit.has(a)) || choices.get(a)!.length - choices.get(b)!.length);

  function place(student: number, visited: Set<number>, balanced: boolean): boolean {
    const options = choices.get(student)!.filter(s => !visited.has(s));
    const free = options.filter(s => groups[s]!.size < (balanced ? original[s]!.length : capacity));
    if (free.length) {
      const best = free.reduce((a, b) => groups[b]!.size < groups[a]!.size ? b : a);
      groups[best]!.add(student);
      return true;
    }
    for (const s of options) {
      if (visited.has(s)) continue;
      visited.add(s);
      const group = groups[s]!;
      for (const other of group) {
        if (place(other, visited, balanced)) {
          group.delete(other);
          group.add(student);
          return true;
        }
      }
    }
    return false;
  }

  const missing: number[] = [];
  for (const student of order) {
    if (!place(student, new Set(), true) && !place(student, new Set(), false)) missing.push(student);
  }
  const imbalance = groups.reduce((sum, group, s) => sum + Math.abs(group.size - original[s]!.length), 0);
  return { groups, missing, imbalance };
}

export function planSchedule(
  school: School, original: EnrollmentPlan, calendar: Calendar, seed: number, schoolIndex: number
): Result<SchoolSchedule> {
  const { courses, counts } = school;
  const result = school.bellSchedule || courses.some(c => c.meeting) ? planBells(school, calendar, schoolIndex) : undefined;
  if (result && !result.valid) return result;
  const bells = result?.data;
  const calendarDays = new Map(school.instructionalDays?.map(d => [d.date, d]));
  const restricted = new Set<number>();
  for (const [i, teacher] of (school.overrides?.teachers ?? []).entries()) {
    if (!teacher.unavailable?.length) continue;
    restricted.add(teacher.index);
    if (!bells || teacher.unavailable.some(rule =>
      (rule.period !== undefined && !bells.labels.includes(String(rule.period))) ||
      rule.cycleDays?.some(day => !school.bellSchedule?.cycle?.includes(day)) ||
      rule.weekdays?.some(day => !(school.bellSchedule?.weekdays ?? [1, 2, 3, 4, 5]).includes(day)))) {
      return { valid: false, diagnostics: [{ severity: "error", code: "invalid_calendar",
        path: `schools[${schoolIndex}].overrides.teachers[${i}].unavailable`,
        message: "Choose unavailable times from a defined bell schedule." }] };
    }
  }
  const requested = school.scheduleConflictPolicy ?? "add-periods";
  const policy = bells && requested === "add-periods" ? "error" : requested;
  const limit = bells?.labels.length ?? school.periodsPerDay ?? 8;
  const capacity = school.classSizePolicy === "overfill" ? Infinity : school.maxClassSize ?? Infinity;
  const terms = new Map(calendar.terms.map(t => [t.title, t]));
  const dates = courses.map(course => (course.terms ?? []).map(title => terms.get(title)!));
  const overlaps = (a: number, b: number) => bells ? courses[a]!.meetingDates!.some(date => bells.dates[b]!.has(date)) : dates[a]!.some(x =>
    dates[b]!.some(y => x.startDate < y.endDate && y.startDate < x.endDate));
  const pinned = courses.map(() => new Set<number>());
  const explicit = new Set<number>();
  for (const { index, enrollments } of school.overrides?.students ?? []) {
    if (!enrollments) continue;
    explicit.add(index);
    for (const request of enrollments) {
      if (request.sectionIndex !== undefined) pinned[request.courseIndex]!.add(index);
    }
  }
  for (const [c, course] of courses.entries()) {
    if (course.keepCohorts || course.cohortSeats) pinned[c] = new Set(original[c]!.flat());
  }
  const order = courses.map((_, c) => c).filter(c => courses[c]!.sections > 0)
    .sort((a, b) => (bells ? bells.available[a]!.length - bells.available[b]!.length : 0) ||
      pinned[b]!.size - pinned[a]!.size);
  function conflict(c: number, message: string): Result<never> {
    return { valid: false, diagnostics: [{
      severity: "error", code: "schedule_conflict", path: `schools[${schoolIndex}].courses[${c}]`,
      message: `${courses[c]!.title}: ${message} ${bells ? "Change the meeting days or available bells." : "Increase periodsPerDay or change the schedule."}`
    }] };
  }

  // Each expansion targets a different period for this course. Recompute staffing
  // so the new section respects teacher limits, fixed assignments and generated IDs.
  const extra = courses.map(() => new Map<number, number>());
  retry: for (;;) {
    const staffing = planTeaching(school, seed, schoolIndex, false, calendar);
    if (!staffing.valid) return staffing;
    const teachers = staffing.data;
    const teams = groupAssignments(school);
    const instructors = teachers.map((sections, c) => sections.map((lead, s) => {
      const team = teams[c]!.get(s);
      return team ? [...new Set(team.map(a => a.teacherIndex))] : lead === undefined ? [] : [lead];
    }));
    const students: EnrollmentPlan = courses.map(() => []);
    const periods: number[][] = courses.map(() => []);
    const scheduled: number[] = [];

    for (const c of order) {
      if (courses[c]!.scheduled === false) {
        students[c] = original[c]!;
        continue;
      }
      const allowed = (period: number) => !bells || bells.available[c]!.includes(period);
      const busy = new Map<number, Set<number>>();
      const teaching = new Map<number, Set<number>>();
      function reserve(map: Map<number, Set<number>>, id: number, period: number) {
        if (!map.has(id)) map.set(id, new Set());
        map.get(id)!.add(period);
      }
      for (const other of scheduled) {
        if (!overlaps(c, other)) continue;
        for (const [s, period] of periods[other]!.entries()) {
          for (const teacher of instructors[other]![s]!) reserve(teaching, teacher, period);
          for (const student of students[other]![s]!) reserve(busy, student, period);
        }
      }
      const groups = original[c]!;
      const slots = periods[c]!;
      const blocked = (s: number, period: number) => {
        return instructors[c]![s]!.some(t => {
          if (teaching.get(t)?.has(period)) return true;
          if (!restricted.has(t)) return false;
          const team = teams[c]!.get(s);
          return courses[c]!.meetingDates!.some(date =>
            (!team || team.some(a => a.teacherIndex === t && (!a.beginDate || a.beginDate <= date) && (!a.endDate || date < a.endDate))) &&
            unavailable(school, t, calendarDays.get(date)!, bells!.labels[period - 1]!));
        });
      };
      const reserveTeacher = (s: number, period: number) => {
        for (const teacher of instructors[c]![s]!) reserve(teaching, teacher, period);
      };
      // Prefer a rotating period that keeps the original balanced section intact.
      // Among imperfect choices, keep fixed seats and minimize student moves.
      for (const [s, members] of groups.entries()) {
        const preferred = extra[c]!.get(s) ?? ((courses[c]!.settingsId ?? c) + s) % limit + 1;
        let best = 0;
        let fewest = Infinity;
        for (let i = 0; i < limit; i++) {
          const period = (preferred - 1 + i) % limit + 1;
          if (!allowed(period) || blocked(s, period)) continue;
          let collisions = 0;
          for (const student of members) {
            if (!busy.get(student)?.has(period)) continue;
            collisions += pinned[c]!.has(student) ? members.length + 1 : 1;
          }
          if (collisions < fewest) {
            best = period;
            fewest = collisions;
          }
          if (!collisions) break;
        }
        if (!best) {
          if (policy !== "add-periods") return conflict(c, `No free period for the teacher of section ${s + 1}.`);
          best = limit + 1;
          while (blocked(s, best) || members.some(id => busy.get(id)?.has(best))) best++;
        }
        slots.push(best);
        reserveTeacher(s, best);
      }
      const clashes = (members: number[], s: number) => members.some(id => busy.get(id)?.has(slots[s]!));
      if (!groups.some(clashes)) {
        students[c] = groups;
      } else {
        // Compare alternatives against earlier courses only.
        for (const [s, period] of slots.entries()) {
          for (const teacher of instructors[c]![s]!) teaching.get(teacher)!.delete(period);
        }
        const size = courses[c]!.classSize;
        const seats = size && !("target" in size) ? Math.min(capacity, "exact" in size ? size.exact : size.max) : capacity;
        const match = (candidate: number[]) => matchSections(groups, candidate, busy, pinned[c]!, explicit, seats);
        let best = match(slots);
        // A rotation through the same periods as a previous course lets whole
        // groups trade sections, even if no single section has a free period.
        const tried = new Set([slots.join(",")]);
        for (const previous of scheduled) {
          if (!best.missing.length && !best.imbalance) break;
          const candidate = periods[previous]!;
          if (candidate.length !== slots.length || tried.has(candidate.join(","))) continue;
          tried.add(candidate.join(","));
          const reserved = new Set<string>();
          const available = candidate.every((period, s) => {
            if (!allowed(period)) return false;
            if (blocked(s, period)) return false;
            for (const teacher of instructors[c]![s]!) {
              const key = teacher + "/" + period;
              if (reserved.has(key)) return false;
              reserved.add(key);
            }
            return true;
          });
          if (!available) continue;
          const alternative = match(candidate);
          if (alternative.missing.length < best.missing.length ||
            (alternative.missing.length === best.missing.length && alternative.imbalance < best.imbalance)) {
            best = alternative;
            slots.splice(0, slots.length, ...candidate);
          }
        }
        const { groups: placed, missing } = best;
        if (missing.length && policy === "add-periods") {
          for (const [s, period] of slots.entries()) reserveTeacher(s, period);
          // Preserve balanced groups when no complete matching fits the current day.
          for (const [s, members] of groups.entries()) {
            if (!clashes(members, s)) continue;
            let period = limit + 1;
            while (blocked(s, period) || members.some(id => busy.get(id)?.has(period))) period++;
            slots[s] = period;
            reserveTeacher(s, period);
          }
          students[c] = groups;
        } else if (missing.length && policy === "allow-conflicts") {
          students[c] = groups;
        } else {
          for (const id of missing) {
            if (policy === "skip" && !explicit.has(id) && !usesRequirements(school) && !courses[c]!.keepCohorts && !courses[c]!.cohortSeats) continue;
            if (policy === "add-sections" && !size && !pinned[c]!.has(id)) {
              for (let p = 1; p <= limit; p++) {
                if (!allowed(p) || busy.get(id)?.has(p) || [...extra[c]!.values()].includes(p)) continue;
                extra[c]!.set(groups.length, p);
                groups.push([]);
                courses[c]!.sections++;
                counts.classes++;
                continue retry;
              }
            }
            return conflict(c, `No compatible section for student index ${id}.`);
          }
          students[c] = placed.map(group => [...group].sort((a, b) => a - b));
        }
      }
      scheduled.push(c);
    }
    if (bells) courses.forEach((course, i) => {
      course.sectionPeriods = periods[i]!.map(slot => bells.labels[slot - 1]!);
    });
    return { valid: true, data: { students, teachers, periods }, diagnostics: staffing.diagnostics };
  }
}
