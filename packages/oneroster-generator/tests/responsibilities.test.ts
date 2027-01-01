import { createOneRoster } from "@nicelion/oneroster";
import { expect, it } from "vitest";
import { generateBaseline, generateFileSet, openDistrict, resolveConfig, type Result, type SchoolConfig } from "../src/index.js";

function unwrap<T>(result: Result<T>) {
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  return result.data;
}
const school = {
  counts: { teachers: 2, students: 0, admins: 0 },
  courses: [{ title: "Geometry", subjects: ["Math"], sections: 2 }],
  overrides: { teachers: [
    { index: 0, qualifications: ["Music"] },
    { index: 1, qualifications: ["math"] }
  ] }
};

it("prefers qualified instructors over balance and diagnoses exceptions under the selected policy", () => {
  const config = { schools: [school] };
  expect(unwrap(generateFileSet(config)).files["enrollments.csv"]!.rows.map(row => row.userSourcedId))
    .toEqual(["teacher-2", "teacher-2"]);
  const defaults = { maxClassesPerTeacher: 1 };
  for (const generate of [resolveConfig, generateBaseline, generateFileSet]) {
    expect(generate({ ...config, defaults })).toMatchObject({
      valid: true, diagnostics: [{ severity: "warning", code: "unqualified_teacher" }]
    });
    expect(generate({ ...config, defaults: { ...defaults, qualificationPolicy: "strict" } })).toMatchObject({
      valid: false, diagnostics: [{ code: "unqualified_teacher" }]
    });
    expect(generate({ ...config, defaults: { ...defaults, qualificationPolicy: "unrestricted" } }))
      .toMatchObject({ valid: true, diagnostics: [] });
  }
});

const team: SchoolConfig = {
  ...school, counts: { ...school.counts, teachers: 4 },
  courses: [{ ...school.courses[0]!, sections: 1 }],
  overrides: { teachers: [
    { index: 0, assignments: [{ courseIndex: 0, endDate: "2025-10-01" }] },
    { index: 1, assignments: [{ courseIndex: 0, beginDate: "2025-10-01" }] },
    { index: 2, assignments: [{ courseIndex: 0, responsibility: "co-teacher" }] },
    { index: 3, assignments: [{ courseIndex: 0, responsibility: "support" }] }
  ] }
};

it("preserves a lead handoff and concurrent team in a saved baseline and validates the exchange", () => {
  const config = { schools: [team] };
  const snapshot = unwrap(generateBaseline(config));
  unwrap(openDistrict(JSON.parse(JSON.stringify(snapshot))));
  const responsibilities = unwrap(resolveConfig(config)).schools[0]!.teachingAssignments!;
  expect(responsibilities.map(a => a.responsibility)).toEqual(["lead", "lead", "co-teacher", "support"]);
  expect(snapshot.settings.schools[0]!.teachingAssignments).toEqual(responsibilities);
  const csv = createOneRoster({ version: "1.2" });
  const parsed = unwrap(csv.parse(unwrap(csv.write(snapshot.roster, "zip"))));
  expect(csv.validate(parsed).valid).toBe(true);
  expect(parsed.files["enrollments.csv"]!.rows).toMatchObject([
    { userSourcedId: "teacher-1", primary: true, endDate: "2025-10-01" },
    { userSourcedId: "teacher-2", primary: true, beginDate: "2025-10-01" },
    { userSourcedId: "teacher-3", primary: false },
    { userSourcedId: "teacher-4", primary: false }
  ]);
});

it("rejects overlapping leads and out-of-term dates before creating a roster", () => {
  for (const [endDate, code] of [["2025-10-02", "conflicting_assignment"], ["2026-10-01", "invalid_assignment_dates"]]) {
    const invalid = structuredClone(team);
    invalid.overrides!.teachers![0]!.assignments![0]!.endDate = endDate;
    expect(resolveConfig({ schools: [invalid] })).toMatchObject({ valid: false, diagnostics: [{ code }] });
  }
});

it("reserves concurrent instructors when choosing periods", () => {
  const config = { schools: [{
    ...school, periodsPerDay: 1,
    courses: ["Math", "Science"].map(title => ({ title, sections: 1 })),
    overrides: { teachers: [
      { index: 0, assignments: [{ courseIndex: 0 }] },
      { index: 1, assignments: [{ courseIndex: 0, responsibility: "support" as const }, { courseIndex: 1 }] }
    ] }
  }] };
  expect(unwrap(generateFileSet(config)).files["classes.csv"]!.rows.map(row => row.periods)).toEqual([["1"], ["2"]]);
});

it("derives the two positions in subject order from declared qualifications", () => {
  const config = { schools: [{
    ...school, staffing: "derived" as const, qualificationPolicy: "strict" as const,
    counts: { students: 0, admins: 0 },
    courses: ["Math", "Music"].map(title => ({ title, subjects: [title], sections: 1 }))
  }] };
  expect(unwrap(generateFileSet(config)).files["enrollments.csv"]!.rows.map(row => row.userSourcedId))
    .toEqual(["teacher-2", "teacher-1"]);
});
