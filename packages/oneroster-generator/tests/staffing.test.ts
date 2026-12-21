import { createOneRoster } from "@nicelion/oneroster";
import { expect, it } from "vitest";
import { generateBaseline, openDistrict, resolveConfig, type Result } from "../src/index.js";

function unwrap<T>(result: Result<T>) {
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  return result.data;
}

const elementary = {
  staffing: "derived" as const,
  grades: ["03"],
  populationSources: [{ grade: "03", cohorts: { count: 4, size: 25 } }],
  courses: ["Math", "Reading", "Science", "History", "Art", "PE"].map((title, settingsId) => ({
    title, settingsId, subjects: [title], sections: 4, keepCohorts: true,
    instructionalCategory: settingsId < 4 ? "classroom-core" : "related-arts"
  }))
};

it("keeps four classroom teachers with their cohorts and rotates two specialists in the bulk ZIP", () => {
  const config = { seed: 100, schools: [elementary] };
  expect(unwrap(resolveConfig(config)).schools[0]!.counts).toMatchObject({ students: 100, teachers: 6, classes: 24 });
  const baseline = unwrap(generateBaseline(config));
  expect(unwrap(openDistrict(JSON.parse(JSON.stringify(baseline)))).current).toEqual(baseline);
  const binding = createOneRoster({ version: "1.2" });
  const parsed = unwrap(binding.parse(unwrap(binding.write(baseline.roster, "zip"))));
  expect(binding.validate(parsed).valid).toBe(true);
  const classes = parsed.files["classes.csv"]!.rows;
  const seats = parsed.files["enrollments.csv"]!.rows;
  const students = seats.filter(e => e.role === "student");
  const staff = seats.filter(e => e.role === "teacher");
  expect(classes).toHaveLength(24);
  expect(students).toHaveLength(600);
  expect(new Set(students.map(e => e.userSourcedId)).size).toBe(100);
  expect(staff).toHaveLength(24);
  expect(new Set(staff.map(e => e.userSourcedId)).size).toBe(6);
  const byCourse = parsed.files["courses.csv"]!.rows.map(course => classes
    .filter(c => c.courseSourcedId === course.sourcedId)
    .map(c => staff.find(e => e.classSourcedId === c.sourcedId)!.userSourcedId));
  expect(new Set(byCourse[0]).size).toBe(4);
  for (const core of byCourse.slice(1, 4)) expect(core).toEqual(byCourse[0]);
  for (const special of byCourse.slice(4)) expect(new Set(special).size).toBe(1);
});

it("splits a department at the section limit and reserves pinned teachers before filling openings", () => {
  const school = {
    maxClassesPerTeacher: 3,
    courses: ["Algebra", "Geometry"].map(title => ({
      title, subjects: ["Math"], sections: 3, instructionalCategory: "departmental-core"
    })),
    overrides: { teachers: [{ index: 1, sourcedId: "lead", assignments: [
      { courseIndex: 0, sectionIndex: 0 }, { courseIndex: 1, sectionIndex: 0 }
    ] }] }
  };
  const config = { defaults: { staffing: "derived" as const }, schools: [school] };
  expect(unwrap(resolveConfig(config)).schools[0]!.counts.teachers).toBe(2);
  const { files } = unwrap(generateBaseline(config)).roster;
  const lead = files["enrollments.csv"]!.rows.filter(e => e.userSourcedId === "lead");
  expect(lead).toHaveLength(3);
  const classes = files["classes.csv"]!.rows;
  for (const course of files["courses.csv"]!.rows) {
    const first = classes.find(c => c.courseSourcedId === course.sourcedId)!;
    expect(lead.map(e => e.classSourcedId)).toContain(first.sourcedId);
  }
  expect(resolveConfig({ ...config, schools: [{ ...school, maxClassesPerTeacher: 1 }] }).valid).toBe(false);
});

it("keeps teachers local and lets a fixed school count override district derivation", () => {
  const school = { courses: [{ title: "Art", sections: 2 }] };
  const defaults = { staffing: "derived" as const };
  const schools = [school, school, { ...school, counts: { teachers: 2 } }];
  const plan = unwrap(resolveConfig({ defaults, schools }));
  expect(plan.schools.map(s => s.counts.teachers)).toEqual([1, 1, 2]);
  const { files } = unwrap(generateBaseline({ defaults, schools })).roster;
  const staff = files["roles.csv"]!.rows.filter(r => r.role === "teacher");
  expect(staff).toHaveLength(4);
  expect(new Set(staff.map(r => r.userSourcedId)).size).toBe(4);
  expect(resolveConfig({ schools: [{ ...school, ...defaults, counts: { teachers: 0 } }] }).valid).toBe(false);
});
