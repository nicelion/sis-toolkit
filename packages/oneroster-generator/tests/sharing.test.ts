import { reviewDistrict } from "./review-district.js";
import sarah from "../examples/sarah.json" with { type: "json" };
import type { DistrictConfig } from "../src/index.js";
import { createOneRoster } from "@nicelion/oneroster";
import { expect, it } from "vitest";
import { generateBaseline, openDistrict, resolveConfig, type Result } from "../src/index.js";

function unwrap<T>(result: Result<T>) {
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  return result.data;
}

const schools = [10, 20].map(settingsId => ({
  settingsId, grades: ["03"], counts: { students: 2, teachers: 2 },
  courses: [
    { settingsId: 1, title: "Math", sections: 1, instructionalCategory: "classroom-core" },
    { settingsId: 2, title: "Music", sections: 1, instructionalCategory: "related-arts" }
  ],
  overrides: { teachers: [0, 1].map(index => ({
    index, assignments: [{ courseIndex: index, sectionIndex: 0 }]
  })) }
}));
const shared = { home: { schoolSettingsId: 20, index: 1 }, hosts: [{ schoolSettingsId: 10, index: 1 }], scope: [10, 20] };

it("shares one music teacher between schools while keeping classroom teachers local", () => {
  const baseline = unwrap(generateBaseline({ schools, sharedTeachers: [shared] }));
  expect(unwrap(openDistrict(JSON.parse(JSON.stringify(baseline)))).current).toEqual(baseline);
  const binding = createOneRoster({ version: "1.2" });
  const parsed = unwrap(binding.parse(unwrap(binding.write(baseline.roster, "zip"))));
  expect(binding.validate(parsed).valid).toBe(true);
  const staff = parsed.files["roles.csv"]!.rows.filter(r => r.role === "teacher");
  expect(staff).toHaveLength(4);
  expect(new Set(staff.map(r => r.userSourcedId)).size).toBe(3);
  const music = parsed.files["classes.csv"]!.rows.filter(c => c.title.startsWith("Music"));
  const teachers = parsed.files["enrollments.csv"]!.rows.filter(e =>
    e.role === "teacher" && music.some(c => c.sourcedId === e.classSourcedId));
  expect(teachers).toHaveLength(2);
  expect(teachers[0]!.userSourcedId).toBe(teachers[1]!.userSourcedId);
});

it("checks scope and all teaching duties including core outside the shared subject", () => {
  const core = { ...shared, home: { ...shared.home, index: 0 }, scope: "district" as const };
  expect(resolveConfig({ schools, sharedTeachers: [core] }).valid).toBe(false);
  expect(generateBaseline({ schools, sharedTeachers: [{ ...core, allowCore: true }] }).valid).toBe(true);
  expect(resolveConfig({ schools, sharedTeachers: [{ ...shared, scope: [20, 30] }] }).valid).toBe(false);
  expect(resolveConfig({ schools, sharedTeachers: [shared, shared] }).valid).toBe(false);
});

it("reserves an exact Music seat without counting the visitor toward host headcount or requiring host Math", () => {
  const visitingStudents = [{ schoolSettingsId: 20, index: 1, hostSchoolSettingsId: 10,
    enrollments: [{ courseSettingsId: 2, sectionIndex: 0 }] }];
  const host = { ...schools[0]!, courses: [schools[0]!.courses[0]!, { ...schools[0]!.courses[1]!, classSize: { exact: 3 } }] };
  const config = { schools: [host, schools[1]!], visitingStudents };
  const plan = unwrap(resolveConfig(config));
  expect(plan.schools.map(s => s.counts.students)).toEqual([2, 2]);
  const baseline = unwrap(generateBaseline(config));
  expect(unwrap(openDistrict(JSON.parse(JSON.stringify(baseline)))).current).toEqual(baseline);
  const binding = createOneRoster({ version: "1.2" });
  const parsed = unwrap(binding.parse(unwrap(binding.write(baseline.roster, "zip"))));
  expect(binding.validate(parsed).valid).toBe(true);
  const students = parsed.files["roles.csv"]!.rows.filter(r => r.role === "student");
  expect(students).toHaveLength(5);
  expect(new Set(students.map(r => r.userSourcedId)).size).toBe(4);
  const visitor = students.find(r => r.userSourcedId === "student-4" && r.orgSourcedId === "school-1");
  expect(visitor).toBeDefined();
  const seats = parsed.files["enrollments.csv"]!.rows.filter(e => e.schoolSourcedId === "school-1" && e.role === "student");
  expect(seats).toHaveLength(5);
  expect(seats.filter(e => e.userSourcedId === "student-4")).toHaveLength(1);
  expect(resolveConfig({ ...config, schools: [{ ...host, maxClassSize: 2 }, schools[1]!] }).valid).toBe(false);
});

it("seats the visitor alongside the host cohort", () => {
  const host = { ...schools[0]!, counts: { teachers: 2 },
    populationSources: [{ grade: "03", cohorts: { count: 1, size: 2 } }],
    courses: schools[0]!.courses.map(course => ({ ...course, keepCohorts: true })) };
  const visitingStudents = [{ schoolSettingsId: 20, index: 0, hostSchoolSettingsId: 10,
    enrollments: [{ courseSettingsId: 2, sectionIndex: 0 }] }];
  const { files } = unwrap(generateBaseline({ schools: [host, schools[1]!], visitingStudents })).roster;
  expect(files["enrollments.csv"]!.rows.filter(e => e.userSourcedId === "student-3" && e.schoolSourcedId === "school-1")).toHaveLength(1);
});

it("preserves an existing teacher's parent and guardian responsibilities at both schools", () => {
  const config = sarah as DistrictConfig;
  const { files } = unwrap(generateBaseline({ ...config, schools: config.schools!.map((s, settingsId) => ({ ...s, settingsId })),
    sharedTeachers: [{ home: { schoolSettingsId: 0, index: 0 }, hosts: [{ schoolSettingsId: 1, index: 0 }], scope: "district" }]
  })).roster;
  expect(files["roles.csv"]!.rows.filter(r => r.userSourcedId === "sarah").map(r => r.role).sort())
    .toEqual(["guardian", "parent", "parent", "teacher", "teacher"]);
});

it("reserves the visiting student's seat with one specialist teaching on separate days", () => {
  const { files } = reviewDistrict({
    scheduling: { level: "master" },
    schools: schools.map((school, index) => ({
      ...school,
      bellSchedule: { bells: [{ period: 1 }, { period: 2 }] },
      courses: school.courses.map((course, period) => ({
        ...course,
        meeting: { period: period + 1, weekdays: [index + 1] },
        classSize: { exact: !index && period ? 3 : 2 }
      }))
    })),
    sharedTeachers: [shared],
    visitingStudents: [{ schoolSettingsId: 20, index: 1, hostSchoolSettingsId: 10,
      enrollments: [{ courseSettingsId: 2, sectionIndex: 0 }] }]
  }, { students: 4, teachers: 3, studentEnrollments: 9 });
  const staff = files["roles.csv"]!.rows.filter(r => r.role === "teacher");
  expect(staff).toHaveLength(4);
  const music = files["classes.csv"]!.rows.filter(c => c.title.startsWith("Music"));
  const members = files["enrollments.csv"]!.rows.filter(e => music.some(c => c.sourcedId === e.classSourcedId));
  const teachers = members.filter(e => e.role === "teacher");
  expect(teachers).toHaveLength(2);
  expect(new Set(teachers.map(e => e.userSourcedId)).size).toBe(1);
  expect(staff.filter(r => r.userSourcedId === teachers[0]!.userSourcedId)).toHaveLength(2);
  expect(members.filter(e => e.userSourcedId === "student-4")).toHaveLength(2);
});

it("checks fixed visitor meetings even without a period search", () => {
  const config = {
    schools: schools.map(({ settingsId }) => ({ settingsId, grades: ["03"], counts: { students: 1 },
      bellSchedule: { bells: [{ period: 1 }] },
      courses: [{ settingsId: 2, title: "Music", sections: 1, meeting: { period: 1 } }] })),
    visitingStudents: [{ schoolSettingsId: 20, index: 0, hostSchoolSettingsId: 10,
      enrollments: [{ courseSettingsId: 2, sectionIndex: 0 }] }]
  };
  expect(generateBaseline(config).diagnostics).toContainEqual(expect.objectContaining({ code: "schedule_conflict" }));
  expect(generateBaseline({ ...config, scheduling: { level: "roster-only" } }).valid).toBe(true);
});

it("uses the home teacher's qualifications for strict host assignments", () => {
  const campuses = ["Music", "Art"].map((title, i) => ({
    settingsId: schools[i]!.settingsId, counts: { teachers: 1, students: 1 }, qualificationPolicy: "strict" as const,
    courses: [{ title, subjects: [title], sections: 1, meeting: { period: 1, weekdays: [i+1] } }],
    bellSchedule: { bells: [{ period: 1 }] },
    overrides: i ? { teachers: [{ index: 0, qualifications: ["Art"] }] } : undefined
  }));
  const result = generateBaseline({ schools: campuses, scheduling: { level: "master" },
    sharedTeachers: [{ home: { schoolSettingsId: 20, index: 0 }, hosts: [{ schoolSettingsId: 10, index: 0 }], scope: "district" }] });
  expect(result.diagnostics).toContainEqual(expect.objectContaining({ code: "unqualified_teacher", severity: "error" }));
});
