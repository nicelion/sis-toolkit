import { reviewDistrict } from "./review-district.js";
import cedar from "../examples/two-schools.json" with { type: "json" };
import { expect, it } from "vitest";
import { generateBaseline, rerollPlan, materializePlan, openDistrict, previewGeneration, type DistrictConfig, type Result } from "../src/index.js";

function unwrap<T>(result: Result<T>) {
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  return result.data;
}

const input: DistrictConfig = {
  seed: 42, calendar: { startDate: "2025-08-01", endDate: "2026-06-30" },
  schools: [{ settingsId: 7, grades: ["07"], counts: { students: 20, teachers: 4 },
    courses: [{ title: "Math", sections: 2 }, { title: "Science", sections: 2 }] }]
};

it("materializes the reviewed students, teachers and periods in every section", () => {
  const plan = unwrap(previewGeneration(input));
  expect(plan.settings.schools[0]!.counts).toMatchObject({ students: 20, teachers: 4, classes: 4 });
  const snapshot = unwrap(materializePlan(plan));
  expect(snapshot).toEqual(unwrap(generateBaseline(input)));
  expect(unwrap(openDistrict(JSON.parse(JSON.stringify(snapshot)))).current).toEqual(snapshot);
  const files = snapshot.roster.files;
  const schedule = plan.schedules[0]!;
  const people = (role: string) => files["roles.csv"]!.rows.filter(r => r.role === role).map(r => r.userSourcedId);
  const students = people("student"), teachers = people("teacher");
  for (const [c, course] of files["courses.csv"]!.rows.entries()) {
    const sections = files["classes.csv"]!.rows.filter(row => row.courseSourcedId === course.sourcedId);
    for (const [s, section] of sections.entries()) {
      expect(section.periods).toEqual([String(schedule.periods[c]![s])]);
      const members = files["enrollments.csv"]!.rows.filter(e => e.classSourcedId === section.sourcedId);
      expect(members.map(row => row.userSourcedId)).toEqual([
        teachers[schedule.teachers[c]![s]!], ...schedule.students[c]![s]!.map(i => students[i])
      ]);
    }
  }
});

it("rejects changed settings and unvalidated copies while keeping the original review immutable", () => {
  const plan = unwrap(previewGeneration(input));
  expect(materializePlan(plan, { ...input, seed: 13 })).toMatchObject({
    valid: false, diagnostics: [{ code: "stale_plan" }]
  });
  const edited = structuredClone(plan);
  edited.schedules[0]!.students[0]![0]!.pop();
  expect(materializePlan(edited).valid).toBe(false);
  expect(Object.isFrozen(plan.schedules[0]!.students[0]![0])).toBe(true);
  expect(materializePlan(plan, input).valid).toBe(true);
  expect(unwrap(previewGeneration(JSON.parse(JSON.stringify(plan.config)))).revisionId).toBe(plan.revisionId);
});

it("rerolls names separately from families, staffing and placements", () => {
  const plan = unwrap(previewGeneration(input));
  const first = unwrap(materializePlan(plan));
  const renamed = unwrap(rerollPlan(plan, { names: 17 }));
  const second = unwrap(materializePlan(renamed));
  expect(renamed.schedules).toEqual(plan.schedules);
  expect(second.families).toEqual(first.families);
  expect(second.roster.files["users.csv"]).not.toEqual(first.roster.files["users.csv"]);
  expect(second.roster.files["enrollments.csv"]).toEqual(first.roster.files["enrollments.csv"]);
  const moved = unwrap(rerollPlan(renamed, { placements: 18 }));
  expect(moved.schedules[0]!.students).not.toEqual(plan.schedules[0]!.students);
  expect(unwrap(materializePlan(moved)).roster.files["users.csv"]).toEqual(second.roster.files["users.csv"]);
  expect(unwrap(generateBaseline(moved.config))).toEqual(unwrap(materializePlan(moved)));
});

it("locks a student's full schedule across rerolls and rejects incompatible locks", () => {
  const original = unwrap(previewGeneration(input));
  const lockStudents = [{ schoolSettingsId: 7, index: 2 }];
  const moved = unwrap(rerollPlan(original, { placements: 93, lockStudents }));
  const replay = unwrap(previewGeneration(JSON.parse(JSON.stringify(moved.config))));
  const before = original.schedules[0]!.students;
  const after = replay.schedules[0]!.students;
  expect(after).not.toEqual(before);
  const sections = (courses: number[][][]) => courses.map(course => course.findIndex(group => group.includes(2)));
  expect(sections(after)).toEqual(sections(before));
  expect(rerollPlan(original, { lockStudents: [{ schoolSettingsId: 7, index: 20 }] })).toMatchObject({
    valid: false, diagnostics: [{ code: "invalid_lock" }]
  });
  const changed = structuredClone(moved.config);
  changed.schools![0]!.courses![0]!.sections = 0;
  expect(previewGeneration(changed).valid).toBe(false);
});

it("counts shared people once and visiting seats at their host", () => {
  const schools = [10, 20].map(settingsId => ({
    settingsId, grades: ["07","08"], counts: { students: 3, teachers: 1 },
    courses: [{ settingsId: 5, title: "Music", sections: 1 }]
  }));
  const plan = unwrap(previewGeneration({
    scheduling: { level: "roster-only" }, schools,
    sharedTeachers: [{ home: { schoolSettingsId: 10, index: 0 }, hosts: [{ schoolSettingsId: 20, index: 0 }], scope: "district" }],
    visitingStudents: [{ schoolSettingsId: 10, index: 1, hostSchoolSettingsId: 20,
      enrollments: [{ courseSettingsId: 5, sectionIndex: 0 }] }]
  }));
  expect(plan.counts).toMatchObject({ students: 6, teachers: 1, sections: 2, studentEnrollments: 7, teacherEnrollments: 2 });
  expect(plan.populations[0]!.studentGrades).toEqual(["07", "08", "07"]);
  expect(plan.populations[0]!.totals).toMatchObject([{ grade: "07", students: 2 }, { grade: "08", students: 1 }]);
  expect(plan.diagnostics.some(d => d.code === "unchecked_schedule")).toBe(true);
  expect(unwrap(materializePlan(plan)).roster.files["enrollments.csv"]!.rows).toHaveLength(9);
});

it("keeps reserved family members in their original positions when locking their schedules", () => {
  const plan = unwrap(previewGeneration({ ...input, families: { mode: "realistic", explicit: [{
    id: "family", composition: "singleParent", students: [{ schoolIndex: 0, grade: "07", sourcedId: "amy" }],
    adults: [{ sourcedId: "sam" }], relationships: [{ studentId: "amy", adultId: "sam", relationship: "mother", guardian: true }]
  }] } }));
  const locked = unwrap(rerollPlan(plan, { placements: 5, lockStudents: [{ schoolSettingsId: 7, index: 0 }] }));
  expect(unwrap(materializePlan(locked)).roster.files["users.csv"]).toEqual(unwrap(materializePlan(plan)).roster.files["users.csv"]);
});

it("rejects a contradictory schedule even when excess requests could otherwise be skipped", () => {
  const school = { ...input.schools![0], classSizePolicy: "skip" as const, maxClassSize: 1,
    placementLocks: [0, 1].map(index => ({ index, enrollments: [{ courseIndex: 0, sectionIndex: 0 }] })) };
  expect(previewGeneration({ schools: [school] })).toMatchObject({ valid: false, diagnostics: [{ code: "class_capacity" }] });
  expect(previewGeneration({ schools: [{ ...school, overrides: {
    students: [{ index: 0, enrollments: [{ courseIndex: 0, sectionIndex: 1 }] }]
  } }] })).toMatchObject({ valid: false, diagnostics: [{ code: "invalid_lock" }] });
});

it("keeps the existing Cedar student-driven district through planning and bulk exchange", () => {
  reviewDistrict(cedar, { students: 3, teachers: 2, sections: 4 });
});
