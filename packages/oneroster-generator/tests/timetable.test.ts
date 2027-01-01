import { createOneRoster } from "@nicelion/oneroster";
import { expect, it } from "vitest";
import { generateFileSet, resolveConfig, generateBaseline, openDistrict, type DistrictConfig, type Result } from "../src/index.js";

function unwrap<T>(r: Result<T>) {
  if (!r.valid) throw Error(JSON.stringify(r.diagnostics));
  return r.data;
}

const binding = createOneRoster({ version: "1.2" });
const counts = { students: 2, teachers: 2, admins: 0, parentsPerStudent: 0 };
const courses = ["History", "Math"].map(title => ({ title, sections: 1 }));
const school = { counts, courses, periodsPerDay: 1 };

function read(config: DistrictConfig, mode: "bulk" | "delta" = "bulk") {
  const data = unwrap(generateFileSet(config, { mode }));
  const files = unwrap(binding.parse(unwrap(binding.write(data, "zip")))).files;
  const enrollments = files["enrollments.csv"]!.rows;
  return files["classes.csv"]!.rows.map(row => ({
    course: row.courseSourcedId, period: row.periods![0]!,
    students: enrollments.filter(e => e.role === "student" && e.classSourcedId === row.sourcedId).map(e => e.userSourcedId),
    teachers: enrollments.filter(e => e.role === "teacher" && e.classSourcedId === row.sourcedId).map(e => e.userSourcedId)
  }));
}

function checkSingleTerm(classes: ReturnType<typeof read>) {
  const seen = new Set<string>();
  for (const row of classes) {
    for (const id of [...row.students, ...row.teachers]) {
      const key = id + "/" + row.period;
      expect(seen.has(key), key).toBe(false);
      seen.add(key);
    }
  }
}

it("keeps the default district and six two-section courses conflict-free across ZIP modes", () => {
  const six = ["Math", "English", "History", "Science", "Art", "Music"].map(title => ({ title, sections: 2 }));
  for (const config of [{}, { seed: 42, schools: [{ counts: { students: 100, teachers: 6 }, courses: six }] }]) {
    const classes = read(config);
    checkSingleTerm(classes);
    expect(read(config, "delta")).toEqual(classes);
    expect(Math.max(...classes.map(c => Number(c.period)))).toBeLessThanOrEqual(8);
    if (config.schools) expect(classes.map(c => c.students.length)).toEqual(Array(12).fill(50));
  }
});

it("extends the day by default without dropping student or teacher enrollments", () => {
  const classes = read({ schools: [school] });
  expect(classes.map(c => c.period)).toEqual(["1", "2"]);
  expect(classes.flatMap(c => c.students)).toHaveLength(4);
  checkSingleTerm(classes);
});

it("allows deliberate student collisions only on request and preserves teacher availability", () => {
  const config: DistrictConfig = { defaults: { scheduleConflictPolicy: "allow-conflicts" }, schools: [school] };
  const classes = read(config);
  expect(classes.map(c => c.period)).toEqual(["1", "1"]);
  expect(classes[0]!.students).toEqual(classes[1]!.students);
  expect(classes[0]!.teachers).not.toEqual(classes[1]!.teachers);
  expect(resolveConfig({ ...config, schools: [{ ...school, counts: { ...counts, teachers: 1 } }] }))
    .toMatchObject({ valid: false, diagnostics: [{ code: "schedule_conflict" }] });
});

it("skips only conflicting automatic enrollments and retains all classes", () => {
  const classes = read({ defaults: { scheduleConflictPolicy: "error" }, schools: [{ ...school, scheduleConflictPolicy: "skip" }] });
  expect(classes).toHaveLength(2);
  expect(classes.flatMap(c => c.students)).toHaveLength(2);
  expect(classes.flatMap(c => c.teachers)).toHaveLength(2);
  checkSingleTerm(classes);
});

it.each(["add-sections", "error", "skip"] as const)("reports an impossible explicit schedule under %s", scheduleConflictPolicy => {
  const overrides = { students: [{ index: 0, enrollments: [
    { courseIndex: 0, sectionIndex: 0 }, { courseIndex: 1, sectionIndex: 0 }
  ] }] };
  const config = { schools: [{ ...school, scheduleConflictPolicy, overrides }] };
  for (const result of [resolveConfig(config), generateFileSet(config)]) {
    expect(result).toMatchObject({ valid: false, diagnostics: [{ code: "schedule_conflict", path: "schools[0].courses[1]" }] });
  }
});

it("moves students to alternate sections without changing pinned seats, course loads or class sizes", () => {
  const config: DistrictConfig = { schools: [{
    counts, periodsPerDay: 2, scheduleConflictPolicy: "error", maxClassSize: 1,
    courses: courses.map(c => ({ ...c, sections: 2 })),
    overrides: { students: [{ index: 0, enrollments: [{ courseIndex: 0, sectionIndex: 1 }, { courseIndex: 1 }] }] }
  }] };
  const classes = read(config);
  expect(classes[2]!.students).toEqual(["student-1"]);
  expect(classes.map(c => c.students.length)).toEqual([1, 1, 1, 1]);
  checkSingleTerm(classes);
});

it("adds a section for complementary free periods and reapplies staffing capacity", () => {
  const config: DistrictConfig = { schools: [{
    counts: { ...counts, teachers: 3 }, periodsPerDay: 2, scheduleConflictPolicy: "add-sections",
    teacherCapacityPolicy: "add-teachers", maxClassesPerTeacher: 1,
    courses: [...courses, { title: "Music", sections: 1 }],
    overrides: { students: [0, 1].map(index => ({
      index, enrollments: [{ courseIndex: index, sectionIndex: 0 }, { courseIndex: 2 }]
    })) }
  }] };
  expect(unwrap(resolveConfig(config)).schools[0]!.counts).toMatchObject({ teachers: 4, classes: 4 });
  const classes = read(config);
  checkSingleTerm(classes);
  expect(classes.map(c => c.students.length)).toEqual([1, 1, 1, 1]);
  expect(classes.map(c => c.period)).toEqual(["1", "2", "1", "2"]);
  const saved = unwrap(generateBaseline(config));
  expect(unwrap(openDistrict(JSON.parse(JSON.stringify(saved)))).current).toStrictEqual(saved);
});

it("allows period reuse for disjoint terms and detects overlap across differently named terms", () => {
  const calendar = { terms: [
    { title: "Fall", startDate: "2025-08-01", endDate: "2025-12-01" },
    { title: "Spring", startDate: "2026-01-01", endDate: "2026-05-01" },
    { title: "Autumn", startDate: "2025-09-01", endDate: "2025-11-01" }
  ] };
  const config = { calendar, schools: [{ ...school, counts: { ...counts, teachers: 3 },
    courses: calendar.terms.map(({ title }) => ({ title, terms: [title], sections: 1 })) }] };
  expect(read(config).map(c => c.period)).toEqual(["1", "1", "2"]);
});

it("rejects invalid day lengths and policies", () => {
  for (const defaults of [{ periodsPerDay: 0 }, { periodsPerDay: 1.5 }, { scheduleConflictPolicy: "ignore" }]) {
    expect(resolveConfig({ defaults }).valid).toBe(false);
  }
});

it("rotates students through earlier period groups before extending a six-period day", () => {
  const classes = read({ schools: [{
    periodsPerDay: 6, scheduleConflictPolicy: "error", counts: { ...counts, teachers: 6, students: 100 },
    courses: Array.from({ length: 6 }, (_, i) => ({ title: "Course " + i, sections: 3 }))
  }] });
  checkSingleTerm(classes);
  expect(classes.flatMap(c => c.students)).toHaveLength(600);
  expect(Math.max(...classes.map(c => Number(c.period)))).toBe(6);
});
