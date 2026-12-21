import { expect, it } from "vitest";
import { generateBaseline, openDistrict, resolveConfig } from "../src/index.js";

const counts = { students: 0, teachers: 1, admins: 0, parentsPerStudent: 0 };
const courses = ["Art", "Music"].map(title => ({ title, sections: 1 }));

it("reserves a teacher only on their actual assignment dates", () => {
  for (const bellSchedule of [undefined, { bells: [{ period: 1 }] }]) {
    const plan = (beginDate: string) => resolveConfig({ schools: [{
      counts, courses, periodsPerDay: 1, scheduleConflictPolicy: "error", bellSchedule,
      overrides: { teachers: [{ index: 0, assignments: [
        { courseIndex: 0, endDate: "2025-10-01" }, { courseIndex: 1, beginDate }
      ] }] }
    }] });
    expect(plan("2025-10-01").diagnostics).toEqual([]);
    expect(plan("2025-09-30")).toMatchObject({ valid: false, diagnostics: [{ code: "schedule_conflict" }] });
  }
});

it("omits periods in roster-only mode and reports skipped checks", () => {
  const config = { scheduling: { level: "roster-only" as const }, schools: [{
    counts: { ...counts, students: 2 }, courses, periodsPerDay: 1
  }] };
  const result = generateBaseline(config);
  expect(result.diagnostics).toMatchObject([{ code: "unchecked_schedule", severity: "warning" }]);
  if (!result.valid) throw Error();
  expect(result.data.roster.files["classes.csv"]!.rows.map(c => c.periods)).toEqual([undefined, undefined]);
  expect(openDistrict(JSON.parse(JSON.stringify(result.data))).valid).toBe(true);
  expect(resolveConfig({ ...config, scheduling: { level: "periods" } }))
    .toMatchObject({ valid: false, diagnostics: [{ code: "schedule_conflict" }] });
});

it("repairs an earlier choice without moving locked students or ignoring availability", () => {
  const schools = [{
    counts: { ...counts, students: 1, teachers: 2 }, courses,
    bellSchedule: { bells: [{ period: 1 }, { period: 2 }] },
    overrides: {
      students: [{ index: 0, enrollments: courses.map((_, courseIndex) => ({ courseIndex, sectionIndex: 0 })) }],
      teachers: [{ index: 1, assignments: [{ courseIndex: 1 }], unavailable: [{ period: 2 }] }]
    }
  }];
  const level = "master" as const;
  expect(resolveConfig({ schools, scheduling: { level, maxAttempts: 1 } }))
    .toMatchObject({ valid: false, diagnostics: [{ code: "search_exhausted" }] });
  for (const strategy of [undefined, "fast", "balanced", "thorough"] as const) {
    const result = resolveConfig({ schools, scheduling: { level, strategy } });
    expect(result).toMatchObject({ valid: true, data: { schools: [{ courses: [
      { sectionPeriods: ["2"] }, { sectionPeriods: ["1"] }
    ] }] } });
  }
  const fixed = schools.map(s => ({ ...s, courses: courses.map(c => ({ ...c, meeting: { period: 1 } })) }));
  expect(resolveConfig({ schools: fixed, scheduling: { level, maxAttempts: 1 } }))
    .toMatchObject({ valid: false, diagnostics: [{ code: "schedule_conflict" }] });
});

const campuses = [1, 2].map(settingsId => ({
  settingsId, counts: { ...counts, students: 1 },
  courses: [{ title: "Art", settingsId: 0, sections: 1 }],
  bellSchedule: { bells: [
    { period: 1, start: "08:00", end: "09:00" },
    { period: 2, start: "09:30", end: "10:30" }
  ] }
}));
const scheduling = { level: "master" as const };
const home = { schoolSettingsId: 1, index: 0 };

it("repairs a shared specialist's travel gap while retaining the daily workload limit", () => {
  const sharedTeachers = [{ home, hosts: [{ schoolSettingsId: 2, index: 0 }], scope: [1, 2], sameDayTravelMinutes: 30 }];
  const config = { schools: campuses, scheduling, sharedTeachers };
  expect(resolveConfig(config)).toMatchObject({ valid: true, data: { schools: [
    { courses: [{ sectionPeriods: ["1"] }] }, { courses: [{ sectionPeriods: ["2"] }] }
  ] } });
  expect(resolveConfig({ ...config, defaults: { teacherWorkload: { maxPeriodsPerDay: 1 } } }))
    .toMatchObject({ valid: false, diagnostics: [{ code: "teacher_workload" }] });
});

it("repairs overlapping periods at a visiting student's primary and host schools", () => {
  const visitingStudents = [{ ...home, hostSchoolSettingsId: 2, enrollments: [{ courseSettingsId: 0, sectionIndex: 0 }] }];
  expect(resolveConfig({ schools: campuses, scheduling, visitingStudents })).toMatchObject({ valid: true, data: { schools: [
    { courses: [{ sectionPeriods: ["1"] }] }, { courses: [{ sectionPeriods: ["2"] }] }
  ] } });
});

it("reports an unchecked rotating workload when omitting the timetable", () => {
  const schools = [{ counts, courses,
    teacherWorkload: { maxPeriodsPerCycle: 1 },
    bellSchedule: { cycle: ["A", "B"], bells: [{ period: 1 }] }
  }];
  expect(resolveConfig({ schools, scheduling: { level: "roster-only" } })).toMatchObject({
    valid: true, diagnostics: [{ code: "unchecked_schedule" }, { code: "unchecked_workload" }]
  });
});

it("keeps both sections above their minimum when students can only attend one period", () => {
  const schools = [{
    counts: { ...counts, teachers: 2, students: 2 },
    bellSchedule: { bells: [{ period: 1 }, { period: 2 }] },
    courses: [
      { title: "Art", sections: 1, meeting: { period: 1 } },
      { title: "Music", sections: 2, classSize: { min: 1, max: 2 } }
    ],
    overrides: { teachers: [{ index: 1, assignments: [{ courseIndex: 1 }] }],
      students: [0, 1].map(index => ({ index, enrollments: [{ courseIndex: 0 }, { courseIndex: 1 }] })) }
  }];
  expect(resolveConfig({ schools, scheduling })).toMatchObject({ valid: false, diagnostics: [{ code: "schedule_conflict" }] });
});
