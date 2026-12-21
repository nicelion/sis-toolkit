import { expect, it } from "vitest";
import { generateBaseline, openDistrict, resolveConfig, type Result } from "../src/index.js";

function unwrap<T>(r: Result<T>) {
  if (!r.valid) throw Error(JSON.stringify(r.diagnostics));
  return r.data;
}

const counts = { students: 4, teachers: 1, admins: 0, parentsPerStudent: 0 };
const shared = { home: { schoolSettingsId: 10, index: 0 }, hosts: [{ schoolSettingsId: 20, index: 0 }], scope: [10, 20] };
function campus(settingsId: number, weekday: number, start?: string, end?: string) {
  return { settingsId, counts, bellSchedule: { bells: [{ period: 1, start, end }] },
    courses: [{ title: "Music", sections: 1, meeting: { weekdays: [weekday] } }] };
}
const schools = [campus(10, 1, "08:00", "09:00"), campus(20, 1, "09:20", "10:20")];

it("keeps a shared specialist at one school per instructional day by default", () => {
  expect(resolveConfig({ schools, sharedTeachers: [shared] })).toMatchObject({
    valid: false, diagnostics: [{ code: "teacher_travel" }]
  });
  expect(resolveConfig({ schools: [schools[0]!, campus(20, 2)], sharedTeachers: [shared] }).diagnostics).toEqual([]);
});

it("checks the actual gap between bells and reports missing timing separately", () => {
  const travel = { ...shared, sameDayTravelMinutes: 20 };
  const result = generateBaseline({ schools, sharedTeachers: [travel] });
  expect(result.valid).toBe(true);
  expect(result.diagnostics).toEqual([]);
  expect(generateBaseline({ schools, sharedTeachers: [{ ...travel, sameDayTravelMinutes: 21 }] }))
    .toMatchObject({ valid: false, diagnostics: [{ code: "teacher_travel" }] });
  expect(resolveConfig({ schools: [schools[0]!, campus(20, 1)], sharedTeachers: [travel] }))
    .toMatchObject({ valid: true, diagnostics: [{ severity: "warning", code: "unchecked_travel" }] });
  expect(resolveConfig({ schools: schools.map(({ settingsId }) => ({ settingsId, counts })),
    sharedTeachers: [shared], strictWarnings: ["unchecked_travel"] }))
    .toMatchObject({ valid: false, diagnostics: [{ code: "unchecked_travel" }] });
});

const specialist = {
  counts, bellSchedule: { bells: [1, 2, 3, 4, 5].map(period => ({ period })) },
  courses: [1, 2, 3, 4, 5].map(day => ({ title: "Art", sections: 4, meeting: { weekdays: [day] } })),
  maxClassesPerTeacher: 20,
  teacherWorkload: { maxPeriodsPerDay: 4, maxPeriodsPerCycle: 20, minPlanningPeriodsPerDay: 1, maxPreparations: 1 }
};

it("staffs twenty weekly Art sections with one specialist and protects planning time", () => {
  const baseline = unwrap(generateBaseline({ schools: [specialist] }));
  expect(unwrap(openDistrict(JSON.parse(JSON.stringify(baseline)))).current).toEqual(baseline);
  const teaching = baseline.roster.files["enrollments.csv"]!.rows.filter(e => e.role === "teacher");
  expect(teaching).toHaveLength(20);
  expect(new Set(teaching.map(e => e.userSourcedId)).size).toBe(1);
  for (const teacherWorkload of [{ maxPeriodsPerDay: 3 }, { maxPeriodsPerCycle: 19 }, { minPlanningPeriodsPerDay: 2 }]) {
    expect(resolveConfig({ schools: [{ ...specialist, teacherWorkload }] }))
      .toMatchObject({ valid: false, diagnostics: [{ code: "teacher_workload" }] });
  }
  expect(resolveConfig({ schools: [{ ...specialist, maxClassesPerTeacher: 19 }] }))
    .toMatchObject({ valid: false, diagnostics: [{ code: "teacher_capacity" }] });
  const courses = specialist.courses.map((c, i) => i ? c : { ...c, title: "Music" });
  expect(resolveConfig({ schools: [{ ...specialist, courses }] }))
    .toMatchObject({ valid: false, diagnostics: [{ code: "teacher_workload" }] });
});

it("reserves unavailable bells before assigning sections and excludes them from planning", () => {
  const overrides = { teachers: [{ index: 0, unavailable: [{ weekdays: [1], period: 1 }] }] };
  const school = { ...specialist, overrides, teacherWorkload: { minPlanningPeriodsPerDay: 0 } };
  const plan = unwrap(resolveConfig({ schools: [school] }));
  expect(plan.schools[0]!.courses[0]!.sectionPeriods!.sort()).toEqual(["2", "3", "4", "5"]);
  expect(resolveConfig({ schools: [{ ...specialist, overrides }] }))
    .toMatchObject({ valid: false, diagnostics: [{ code: "teacher_workload" }] });
  expect(resolveConfig({ schools: [{ ...school, overrides: { teachers: [{ index: 0, unavailable: [{ weekdays: [1] }] }] } }] }))
    .toMatchObject({ valid: false, diagnostics: [{ code: "schedule_conflict" }] });
});
