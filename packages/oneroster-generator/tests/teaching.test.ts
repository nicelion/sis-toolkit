import { createOneRoster } from "@nicelion/oneroster";
import { expect, it } from "vitest";
import { generateBaseline, generateFileSet, openDistrict, resolveConfig, type DistrictConfig, type Result } from "../src/index.js";

function unwrap<T>(result: Result<T>) {
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  return result.data;
}

const csv = createOneRoster({ version: "1.2" });
const counts = { students: 0, teachers: 2, admins: 0, parentsPerStudent: 0 };
const school = { counts, courses: [{ title: "Geometry", sections: 7 }] };

function read(config: DistrictConfig, mode: "bulk" | "delta" = "bulk") {
  const records = unwrap(generateFileSet(config, { mode }));
  const files = unwrap(csv.parse(unwrap(csv.write(records, "zip")))).files;
  const teachers = files["enrollments.csv"]?.rows.filter(e => e.role === "teacher") ?? [];
  return files["classes.csv"]!.rows.map(section => {
    const rows = teachers.filter(e => e.classSourcedId === section.sourcedId);
    expect(rows.length).toBeLessThanOrEqual(1);
    return { course: section.courseSourcedId, teacher: rows[0]?.userSourcedId, period: section.periods?.[0] };
  });
}

it("keeps multiple sections with one teacher per course and replays the seed in both modes", () => {
  const courses = Array.from({ length: 6 }, (_, i) => ({ title: "Course " + i, sections: 3 }));
  const config = { schools: [{ counts: { ...counts, teachers: 6 }, courses }] };
  const classes = read(config);
  expect(read(config, "delta")).toEqual(classes);
  expect(read({ ...config, seed: 123 })).not.toEqual(classes);
  expect(new Set(classes.map(c => c.teacher)).size).toBe(6);
  for (const row of classes) {
    expect(classes.filter(c => c.teacher === row.teacher).map(c => c.course)).toEqual(Array(3).fill(row.course));
  }
});

it("groups related courses even when their input order alternates", () => {
  const courses = ["Mathematics", "Science", "Mathematics", "Science"].map((subject, i) =>
    ({ title: "Course " + i, subjects: [subject], sections: 1 }));
  const overrides = { teachers: [{ index: 1, sourcedId: "specialist", subjects: ["mathematics"] }] };
  const teachers = read({ schools: [{ counts, courses, overrides }] }).map(r => r.teacher);
  expect(teachers).toEqual(["specialist", "teacher-1", "specialist", "teacher-1"]);
});

it("reserves specific sections before whole courses and honors custom teacher IDs", () => {
  const teachers = [
    { index: 0, sourcedId: "A", assignments: [{ courseIndex: 0 }] },
    { index: 1, sourcedId: "B", assignments: [{ courseIndex: 0, sectionIndex: 1 }] }
  ];
  const config = { schools: [{ ...school, overrides: { teachers } }] };
  expect(read(config).map(c => c.teacher)).toEqual(["A", "B", "A", "A", "A", "A", "A"]);
  expect(resolveConfig({ ...config, defaults: { maxClassesPerTeacher: 4 } })).toMatchObject({
    valid: false, diagnostics: [{ code: "teacher_capacity" }]
  });
});

it.each([
  [[{ courseIndex: 1 }], "invalid_course"],
  [[{ courseIndex: 0, sectionIndex: 7 }], "invalid_section"],
  [[{ courseIndex: 0 }, { courseIndex: 0 }], "conflicting_assignment"]
] as const)("rejects invalid teacher assignments %j", (assignments, code) => {
  const overrides = { teachers: [{ index: 0, assignments }] };
  expect(resolveConfig({ schools: [{ ...school, overrides }] })).toMatchObject({ valid: false, diagnostics: [{ code }] });
});

it.each([
  ["overload", [4, 3]], ["add-teachers", [2, 2, 2, 1]], ["skip", [2, 2]]
] as const)("balances workloads with the %s policy", (teacherCapacityPolicy, loads) => {
  const config = { defaults: { maxClassesPerTeacher: 2 }, schools: [{ ...school, teacherCapacityPolicy }] };
  expect(unwrap(resolveConfig(config)).schools[0]!.counts.teachers).toBe(loads.length);
  const classes = read(config);
  expect(classes).toHaveLength(7);
  const teachers = classes.map(c => c.teacher).filter(Boolean);
  expect([...new Set(teachers)].map(id => teachers.filter(t => t === id).length).sort().reverse()).toEqual(loads);
});

it("reports insufficient capacity by default and permits deliberately unstaffed schools", () => {
  const config = { schools: [school], defaults: { maxClassesPerTeacher: 2 } };
  for (const result of [resolveConfig(config), generateFileSet(config)]) {
    expect(result).toMatchObject({ valid: false, diagnostics: [{ code: "teacher_capacity" }] });
  }
  const empty = { ...school, counts: { ...counts, teachers: 0 } };
  expect(read({ schools: [empty] }).every(row => !row.teacher)).toBe(true);
  expect(read({ schools: [{ ...empty, teacherCapacityPolicy: "add-teachers" }] }).every(row => row.teacher)).toBe(true);
});

it("staffs sections added for student demand", () => {
  const config: DistrictConfig = { schools: [{
    counts: { ...counts, teachers: 1, students: 11 }, courses: [{ title: "Maps", sections: 1 }],
    maxClassSize: 3, classSizePolicy: "add-sections", maxClassesPerTeacher: 2, teacherCapacityPolicy: "add-teachers"
  }] };
  expect(unwrap(resolveConfig(config)).schools[0]!.counts).toMatchObject({ classes: 4, teachers: 2 });
  expect(new Set(read(config).map(row => row.teacher)).size).toBe(2);
});

it("extends periods for overlapping terms and reuses them in a disjoint term", () => {
  const calendar = { terms: [
    { title: "Fall", startDate: "2025-08-01", endDate: "2025-12-01" },
    { title: "Autumn", startDate: "2025-09-01", endDate: "2025-11-01" },
    { title: "Spring", startDate: "2026-01-01", endDate: "2026-05-01" }
  ] };
  const courses = calendar.terms.map(({ title }) => ({ title, sections: 5, terms: [title] }));
  const classes = read({ calendar, schools: [{ counts: { ...counts, teachers: 1 }, courses }] });
  expect(new Set(classes.map(c => c.period)).size).toBe(10);
  expect(new Set(classes.filter(c => c.course !== "course-1-3").map(c => c.period)).size).toBe(10);
});

it("preserves fixed assignments and generated teachers when reopening a baseline", () => {
  const config: DistrictConfig = {
    defaults: { maxClassesPerTeacher: 2, teacherCapacityPolicy: "add-teachers" },
    schools: [{
      counts,
      courses: ["Algebra", "Geometry"].map(title => ({ title, subjects: ["Mathematics"], sections: 3 })),
      overrides: { teachers: [
        { index: 0, sourcedId: "T01", assignments: [{ courseIndex: 0 }] },
        { index: 1, sourcedId: "T02", subjects: ["Mathematics"], assignments: [{ courseIndex: 0, sectionIndex: 2 }] }
      ] }
    }]
  };
  const saved = unwrap(generateBaseline(config));
  const reopened = unwrap(openDistrict(JSON.parse(JSON.stringify(saved)))).current;
  expect(reopened).toStrictEqual(saved);
  expect(reopened.settings.schools[0]!.counts.teachers).toBe(3);
  const algebra = read(config).filter(c => c.course === "course-1-1");
  expect(algebra.map(c => c.teacher)).toEqual(["T01", "T01", "T02"]);
});
