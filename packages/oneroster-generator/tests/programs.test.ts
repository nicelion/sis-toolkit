import { createOneRoster } from "@nicelion/oneroster";
import { expect, it } from "vitest";
import { generateBaseline, openDistrict, resolveConfig, type SchoolConfig, type Result } from "../src/index.js";

function unwrap<T>(result: Result<T>) {
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  return result.data;
}

const school: SchoolConfig = {
  grades: ["09", "10"], counts: { students: 24 },
  courses: ["Math", "Advanced", "English", "Reading", "Music", "Art"].map((title, settingsId) => ({
    title, settingsId, sections: 1, grades: [1, 3].includes(settingsId) ? ["10"] : ["09"]
  })),
  enrollmentRequirements: [
    { grade: "09", kind: "required", courseSettingsIds: [0, 2] },
    { grade: "09", kind: "choose-one", courseSettingsIds: [4, 5] }
  ],
  courseLoads: { "09": { min: 3, target: 3, max: 3 } },
  studentPrograms: [
    { settingsId: 1, studentIndexes: [0], rules: [{ grade: "09", require: [1], exclude: [0] }] },
    { settingsId: 2, studentIndexes: [2], rules: [{ grade: "09", require: [3], exclude: [2] }] }
  ]
};

function schedules(input: SchoolConfig, seed = 43) {
  const baseline = unwrap(generateBaseline({ schools: [input], seed }));
  expect(unwrap(openDistrict(JSON.parse(JSON.stringify(baseline)))).current).toEqual(baseline);
  const csv = createOneRoster({ version: "1.2" });
  const parsed = unwrap(csv.parse(unwrap(csv.write(baseline.roster, "zip"))));
  expect(csv.validate(parsed).valid).toBe(true);
  const files = parsed.files;
  return files["users.csv"]!.rows.filter(u => u.grades?.[0] === "09").map(u =>
    files["enrollments.csv"]!.rows.filter(e => e.userSourcedId === u.sourcedId).map(e =>
      files["classes.csv"]!.rows.find(c => c.sourcedId === e.classSourcedId)!.title.split(" ")[0]));
}

it("replays acceleration and intervention without changing grade, load or other students' eligibility", () => {
  const rows = schedules(school);
  expect(rows).toHaveLength(12);
  for (const [i, courses] of rows.entries()) {
    expect(courses).toHaveLength(3);
    expect(courses).toContain(i === 0 ? "Advanced" : "Math");
    expect(courses).toContain(i === 1 ? "Reading" : "English");
  }
  expect(schedules(school)).toEqual(rows);
});

it("seeds interests and grade-specific pathway steps independently of names and fixed choices", () => {
  const input: SchoolConfig = {
    ...school,
    studentPrograms: [
      { settingsId: 3, participationRate: 0.5, rules: [{ grade: "09", prefer: [5] }] },
      { settingsId: 4, participationRate: 1, rules: [
        { grade: "09", require: [1], exclude: [0] }, { grade: "10", require: [1] }
      ] }
    ],
    overrides: { students: [{ index: 0, enrollments: [1,2,4].map(courseIndex => ({ courseIndex, sectionIndex: 0 })) }] }
  };
  const rows = schedules(input);
  expect(rows[0]).toContain("Music");
  expect(rows.every(r => r.includes("Advanced"))).toBe(true);
  expect(rows.some(r => r.includes("Art"))).toBe(true);
  expect(rows).not.toEqual(schedules(input, 1234));
  input.overrides!.students!.push({ index: 2, givenName: "June" });
  expect(rows).toEqual(schedules(input));
});

it("diagnoses conflicts instead of skipping a program requirement or replacing a fixed choice", () => {
  const overloaded = resolveConfig({ schools: [{ ...school, maxClassSize: 12, classSizePolicy: "skip" }] });
  expect(overloaded.valid).toBe(false);
  expect(overloaded.diagnostics[0]?.code).toBe("class_capacity");

  const conflicting = resolveConfig({ schools: [{ ...school, studentPrograms: [
    ...school.studentPrograms!, { settingsId: 5, studentIndexes: [0], rules: [{ grade: "09", exclude: [1] }] }
  ] }] });
  expect(conflicting.valid).toBe(false);
  expect(conflicting.diagnostics[0]?.message).toMatch(/Student 0.*conflicting/);

  const fixed = resolveConfig({ schools: [{ ...school, overrides: { students: [{
    index: 0, enrollments: [0,2,4].map(courseIndex => ({ courseIndex }))
  }] } }] });
  expect(fixed.valid).toBe(false);
  expect(fixed.diagnostics[0]?.path).toContain("enrollments");
});
