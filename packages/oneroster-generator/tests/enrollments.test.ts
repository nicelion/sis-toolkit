import { createOneRoster } from "@nicelion/oneroster";
import { expect, it } from "vitest";
import { generateFileSet, resolveConfig, type DistrictConfig, type Result, type SchoolConfig } from "../src/index.js";

function unwrap<T>(r: Result<T>) {
  if (!r.valid) throw Error(JSON.stringify(r.diagnostics));
  return r.data;
}

const csv = createOneRoster({ version: "1.2" });
const counts = { students: 11, teachers: 1, admins: 0, parentsPerStudent: 0 };
const school = { counts, courses: [{ title: "Maps", sections: 3 }] };

function read(config: DistrictConfig, mode: "bulk" | "delta" = "bulk") {
  const records = unwrap(generateFileSet(config, { mode }));
  const files = unwrap(csv.parse(unwrap(csv.write(records, "zip")))).files;
  const enrollments = files["enrollments.csv"]?.rows ?? [];
  return files["classes.csv"]!.rows.map(section => {
    const rows = enrollments.filter(e => e.classSourcedId === section.sourcedId);
    expect(rows.filter(e => e.role === "teacher")).toHaveLength(1);
    return { course: section.courseSourcedId, students: rows.filter(e => e.role === "student").map(e => e.userSourcedId) };
  });
}

it("balances each course independently without duplicating students across its sections", () => {
  const config = { schools: [{ ...school, courses: [...school.courses, { title: "Art", sections: 3 }] }] };
  const classes = read(config);
  expect(read(config, "delta")).toEqual(classes);
  expect(read({ ...config, seed: 123 })).not.toEqual(classes);
  expect(classes[0]!.students).not.toEqual(classes[1]!.students);
  for (const course of ["course-1-1", "course-1-2"]) {
    const sections = classes.filter(c => c.course === course);
    expect(sections.map(s => s.students.length)).toEqual([4, 4, 3]);
    expect(new Set(sections.flatMap(s => s.students)).size).toBe(11);
  }
});

it.each([
  ["overfill", [4, 4, 3]], ["add-sections", [3, 3, 3, 2]], ["skip", [3, 3, 3]]
] as const)("applies %s to student seats and previews the final section count", (classSizePolicy, sizes) => {
  const config = { defaults: { maxClassSize: 3, classSizePolicy }, schools: [school] };
  const preview = unwrap(resolveConfig(config)).schools[0]!;
  expect(preview.counts.classes).toBe(sizes.length);
  expect(preview.courses[0]!.sections).toBe(sizes.length);
  const classes = read(config);
  expect(classes.map(s => s.students.length)).toEqual(sizes);
  expect(read(config, "delta")).toEqual(classes);
});

it("reports insufficient seats by default and honors school overrides", () => {
  const defaults = { maxClassSize: 3 };
  const config = { defaults, schools: [school] };
  for (const result of [resolveConfig(config), generateFileSet(config)]) {
    expect(result).toMatchObject({ valid: false, diagnostics: [
      { code: "class_capacity", path: "schools[0].courses[0].sections" }
    ] });
  }
  expect(read({ defaults, schools: [{ ...school, maxClassSize: 4 }] })).toHaveLength(3);
  expect(read({ defaults, schools: [{ ...school, classSizePolicy: "add-sections" }] })).toHaveLength(4);
});

it("uses distinct courses, zero-based schedule overrides and fixed seats before filling the remaining places", () => {
  const config: DistrictConfig = {
    defaults: { coursesPerStudent: 2, maxClassSize: 4 },
    schools: [{ counts, courses: ["A", "B", "C"].map(title => ({ title, sections: 2 })),
      overrides: { students: [
        { index: 0, enrollments: [{ courseIndex: 1, sectionIndex: 1 }] },
        { index: 1, enrollments: [] },
        { index: 2, enrollments: [{ courseIndex: 1 }, { courseIndex: 0 }] }
      ] } }]
  };
  const classes = read(config);
  const schedule = (id: string) => classes.filter(s => s.students.some(student => student === id));
  expect(schedule("student-1")).toEqual([classes[4]]);
  expect(schedule("student-2")).toEqual([]);
  expect(schedule("student-3").map(s => s.course).sort()).toEqual(["course-1-1", "course-1-2"]);
  for (let i = 3; i <= 11; i++) {
    const assigned = schedule("student-" + i);
    expect(assigned).toHaveLength(2);
    expect(new Set(assigned.map(s => s.course)).size).toBe(2);
  }
  expect(classes.every(c => c.students.length <= 4)).toBe(true);
  expect(read({ schools: [{ ...school, coursesPerStudent: 0 }] }).flatMap(c => c.students)).toEqual([]);
});

it("reserves scarce grade-eligible places before assigning flexible students", () => {
  const classes = read({ schools: [{ grades: ["01", "02"], counts: { ...counts, students: 4 },
    maxClassSize: 2, coursesPerStudent: 1,
    courses: [{ subjects: ["Mathematics"], sections: 1 }, { title: "Local", sections: 1 }]
  }] });
  expect(classes.map(c => c.students)).toEqual([["student-1", "student-3"], ["student-2", "student-4"]]);
});

it.each([
  [{ maxClassSize: 0 }, "invalid_value"],
  [{ coursesPerStudent: -1 }, "invalid_value"],
  [{ coursesPerStudent: 2 }, "insufficient_courses"],
  [{ overrides: { students: [{ index: 0, enrollments: [{ courseIndex: 0 }, { courseIndex: 0 }] }] } }, "duplicate_course"],
  [{ overrides: { students: [{ index: 0, enrollments: [{ courseIndex: 0, sectionIndex: 3 }] }] } }, "invalid_section"],
  [{ grades: ["01", "02"], courses: [{ subjects: ["Mathematics"] }],
    overrides: { students: [{ index: 1, enrollments: [{ courseIndex: 0 }] }] } }, "invalid_course"]
] satisfies [SchoolConfig, string][])("rejects invalid scheduling settings %j", (input, code) => {
  expect(generateFileSet({ schools: [{ ...school, ...input }] })).toMatchObject({
    valid: false, diagnostics: [{ code }]
  });
});

it.each(["skip", "add-sections", "overfill"] as const)("handles %s when a subset of courses is requested", policy => {
  const config: DistrictConfig = {
    defaults: { maxClassSize: 2, classSizePolicy: policy, coursesPerStudent: 2 },
    schools: [{ counts, courses: ["Art", "Music", "History"].map(title => ({ title, sections: 1 })) }]
  };
  const classes = read(config);
  const students = classes.flatMap(c => c.students);
  expect(students).toHaveLength(policy === "skip" ? 6 : 22);
  expect(classes).toHaveLength(policy === "add-sections" ? 11 : 3);
  if (policy !== "overfill") expect(classes.every(s => s.students.length <= 2)).toBe(true);
  for (const id of new Set(students)) {
    const enrolled = classes.filter(s => s.students.includes(id));
    expect(new Set(enrolled.map(s => s.course)).size).toBe(enrolled.length);
    expect(enrolled).toHaveLength(policy === "skip" ? 1 : 2);
  }
});

it("does not relocate fixed section requests or activate unscheduled courses", () => {
  const config: SchoolConfig = {
    counts: { ...counts, students: 3 }, maxClassSize: 1,
    courses: [{ title: "Maps", sections: 2 }, { title: "Unscheduled", sections: 0 }],
    overrides: { students: [0, 1].map(index => ({ index, enrollments: [{ courseIndex: 0, sectionIndex: 1 }] })) }
  };
  const run = (classSizePolicy: SchoolConfig["classSizePolicy"]) => ({ schools: [{ ...config, classSizePolicy }] });
  for (const policy of ["error", "add-sections"] as const) {
    expect(resolveConfig(run(policy))).toMatchObject({ valid: false, diagnostics: [
      { code: "class_capacity", path: "schools[0].overrides.students[1].enrollments[0].sectionIndex" }
    ] });
  }
  expect(read(run("skip")).map(c => c.students)).toEqual([["student-3"], ["student-1"]]);
  expect(read(run("overfill")).map(c => c.students)).toEqual([["student-3"], ["student-1", "student-2"]]);
});
