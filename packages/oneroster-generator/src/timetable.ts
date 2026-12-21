import type { PeriodChoices } from "./search.js";
import { unavailable } from "./workload.js";
import { groupAssignments } from "./responsibilities.js";
import { usesRequirements } from "./requirements.js";
import { planBells } from "./bells.js";
import type { ResolvedDistrictConfig, Result } from "./config.js";
import type { EnrollmentPlan } from "./enrollments.js";
import { planTeaching, type TeachingPlan } from "./teaching.js";

type School = ResolvedDistrictConfig["schools"][number];
type Calendar = ResolvedDistrictConfig["calendar"];

/** Scheduled sections at one school, indexed by course and section. */
export interface SchoolSchedule {
  /** Primary student indexes followed by visitors in district visit order. */
  students: EnrollmentPlan;
  /** Lead teachers by school position. See teachingAssignments for detailed teams. */
  teachers: TeachingPlan;
  /** One-based slots. Empty per course in roster-only mode. */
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
  school: School, original: EnrollmentPlan, calendar: Calendar, seed: number, schoolIndex: number,
  scheduling?: ResolvedDistrictConfig["scheduling"], choices?: PeriodChoices
): Result<SchoolSchedule> {
  const { courses, counts } = school;
  if (scheduling?.level === "roster-only") {
    const staffing = planTeaching(school, seed, schoolIndex, false, calendar);
    if (!staffing.valid) return staffing;
    return { valid: true, data: { students: original, teachers: staffing.data, periods: courses.map(() => []) },
      diagnostics: [...staffing.diagnostics, { severity: "warning", code: "unchecked_schedule",
        path: `schools[${schoolIndex}]`, message: "Roster only. Select periods or master to check meetings, conflicts and availability." }] };
  }
  const result = scheduling?.level === "master" || school.bellSchedule || courses.some(c => c.meeting) ? planBells(school, calendar, schoolIndex) : undefined;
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
  const requested = school.scheduleConflictPolicy ?? (scheduling ? "error" : "add-periods");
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
    // Use the same half-open boundaries as the teacher enrollments. A single
    // teacher can return for a second interval in the same section.
    function duties(c: number, s: number, t: number) {
      const team = teams[c]!.get(s);
      return team ? team.filter(a => a.teacherIndex === t) : [{ beginDate: undefined, endDate: undefined }];
    }
    function concurrent(t: number, c: number, s: number, other: number, section: number) {
      if (!teams[c]!.has(s) && !teams[other]!.has(section)) return true;
      return duties(c, s, t).some(a => duties(other, section, t).some(b => {
        const start = [a.beginDate ?? "", b.beginDate ?? ""].sort()[1]!;
        const end = [a.endDate ?? "~", b.endDate ?? "~"].sort()[0]!;
        if (start >= end) return false;
        if (bells) return courses[c]!.meetingDates!.some(date =>
          start <= date && date < end && bells.dates[other]!.has(date));
        return dates[c]!.some(x => dates[other]!.some(y =>
          x.startDate < y.endDate && y.startDate < x.endDate &&
          x.startDate < end && y.startDate < end && start < x.endDate && start < y.endDate));
      }));
    }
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
      const teaching = new Map<string, [number, number][]>();
      function reserveTeacher(course: number, section: number, period: number) {
        for (const teacher of instructors[course]![section]!) {
          const key = teacher + "/" + period;
          if (!teaching.has(key)) teaching.set(key, []);
          teaching.get(key)!.push([course, section]);
        }
      }
      function releaseTeachers() {
        for (const [key, list] of teaching) teaching.set(key, list.filter(([course]) => course !== c));
      }
      function reserve(map: Map<number, Set<number>>, id: number, period: number) {
        if (!map.has(id)) map.set(id, new Set());
        map.get(id)!.add(period);
      }
      for (const other of scheduled) {
        if (!overlaps(c, other)) continue;
        for (const [s, period] of periods[other]!.entries()) {
          reserveTeacher(other, s, period);
          for (const student of students[other]![s]!) reserve(busy, student, period);
        }
      }
      const groups = original[c]!;
      const slots = periods[c]!;
      const blocked = (s: number, period: number) => {
        return instructors[c]![s]!.some(t => {
          if (teaching.get(t + "/" + period)?.some(([o, i]) => concurrent(t, c, s, o, i))) return true;
          if (!restricted.has(t)) return false;
          const team = teams[c]!.get(s);
          return courses[c]!.meetingDates!.some(date =>
            (!team || team.some(a => a.teacherIndex === t && (!a.beginDate || a.beginDate <= date) && (!a.endDate || date < a.endDate))) &&
            unavailable(school, t, calendarDays.get(date)!, bells!.labels[period - 1]!));
        });
      };
      // Prefer a rotating period that keeps the original balanced section intact.
      // Among imperfect choices, keep fixed seats and minimize student moves.
      for (const [s, members] of groups.entries()) {
        const preferred = extra[c]!.get(s) ?? ((courses[c]!.settingsId ?? c) + s) % limit + 1;
        const alternatives: { period: number; collisions: number }[] = [];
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
          if (choices) alternatives.push({ period, collisions });
          if (collisions < fewest) {
            best = period;
            fewest = collisions;
          }
          if (!choices && !collisions) break;
        }
        if (choices) best = choices.choose(alternatives.sort((a, b) => a.collisions - b.collisions).map(a => a.period)) ?? 0;
        if (!best) {
          if (policy !== "add-periods") return conflict(c, `No free period for the teacher of section ${s + 1}.`);
          best = limit + 1;
          while (blocked(s, best) || members.some(id => busy.get(id)?.has(best))) best++;
        }
        slots.push(best);
        reserveTeacher(c, s, best);
      }
      const clashes = (members: number[], s: number) => members.some(id => busy.get(id)?.has(slots[s]!));
      if (!groups.some(clashes)) {
        students[c] = groups;
      } else {
        // Compare alternatives against earlier courses only.
        releaseTeachers();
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
          const available = candidate.every((period, s) => {
            if (!allowed(period) || blocked(s, period)) return false;
            reserveTeacher(c, s, period);
            return true;
          });
          releaseTeachers();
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
          for (const [s, period] of slots.entries()) reserveTeacher(c, s, period);
          // Preserve balanced groups when no complete matching fits the current day.
          for (const [s, members] of groups.entries()) {
            if (!clashes(members, s)) continue;
            let period = limit + 1;
            while (blocked(s, period) || members.some(id => busy.get(id)?.has(period))) period++;
            slots[s] = period;
            reserveTeacher(c, s, period);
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
          if (size && "min" in size && placed.some(group => group.size < size.min)) {
            return conflict(c, `Each section needs at least ${size.min} students.`);
          }
          students[c] = placed.map(group => [...group].sort((a, b) => a - b));
        }
      }
      scheduled.push(c);
    }
    if (bells || scheduling) courses.forEach((course, i) => {
      course.sectionPeriods = periods[i]!.map(slot => bells?.labels[slot - 1] ?? String(slot));
    });
    return { valid: true, data: { students, teachers, periods }, diagnostics: staffing.diagnostics };
  }
}
