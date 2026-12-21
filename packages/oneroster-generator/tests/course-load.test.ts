import { createOneRoster } from "@nicelion/oneroster";
import { expect, it } from "vitest";
import { generateFileSet, generateBaseline, openDistrict, resolveConfig, type SchoolConfig, type Result } from "../src/index.js";

function unwrap<T>(result: Result<T>) {
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  return result.data;
}

const core = ["English", "Math", "Science", "History", "PE"];
const school: SchoolConfig = {
  counts: { students: 24 }, grades: ["09"],
  courses: [...core, "Art", "Music", "Drama", "Advisory"].map((title, i) => ({
    title, settingsId: i, sections: 1, countsTowardLoad: title !== "Advisory"
  })),
  enrollmentRequirements: [
    { grade: "09", kind: "required", courseSettingsIds: [0,1,2,3,4,8] },
    { grade: "09", kind: "optional", courseSettingsIds: [5,6,7] }
  ],
  courseLoads: { "09": { min: 6, target: 7, max: 8 } },
  overrides: { students: [{ index: 0, enrollments: [0,1,2,3,4,6,7,8].map(courseIndex => ({ courseIndex, sectionIndex: 0 })) }] }
};

function read(input: SchoolConfig, seed = 42) {
  const baseline = unwrap(generateBaseline({ seed, schools: [input] }));
  expect(unwrap(openDistrict(JSON.parse(JSON.stringify(baseline)))).current).toEqual(baseline);
  const binding = createOneRoster({ version: "1.2" });
  const parsed = unwrap(binding.parse(unwrap(binding.write(unwrap(generateFileSet({ seed, schools: [input] })), "zip"))));
  expect(binding.validate(parsed).valid).toBe(true);
  const files = parsed.files;
  const students = files["users.csv"]!.rows.filter(u => u.grades?.length);
  const classes = files["classes.csv"]!.rows;
  const placements = files["enrollments.csv"]!.rows;
  const schedules = students.map(u =>
    placements.filter(e => e.userSourcedId === u.sourcedId).map(e =>
      classes.find(c => c.sourcedId === e.classSourcedId)!.title.split(" ")[0]));
  return { schedules, classes, placements };
}

it("adds two seeded electives after five core courses and schedules advisory outside the load", () => {
  const { schedules, classes } = read(school);
  for (const courses of schedules) {
    expect(courses).toHaveLength(8);
    expect(courses).toEqual(expect.arrayContaining([...core, "Advisory"]));
  }
  expect(schedules[0]).toContain("Drama");
  expect(classes.find(c => c.title.startsWith("Advisory"))!.periods).toHaveLength(1);
  expect(read(school).schedules).toEqual(schedules);
  expect(read(school, 43).schedules).not.toEqual(schedules);
});

it("fills toward the target within capacity and distributes excess exact seats evenly", () => {
  const input: SchoolConfig = {
    counts: { students: 10 }, grades: ["09"],
    courses: [
      { title: "English", settingsId: 1, sections: 1 },
      { title: "Art", sections: 1, classSize: { min: 1, max: 5 } },
      { title: "Music", sections: 1, classSize: { exact: 4 } }
    ],
    enrollmentRequirements: [{ grade: "09", kind: "required", courseSettingsIds: [1] }],
    courseLoads: { "09": { min: 1, target: 2, max: 3 } }
  };
  expect(read(input).schedules.filter(s => s.length === 2)).toHaveLength(9);
  input.courses![2]!.classSize = { exact: 10 };
  input.courses![1]!.classSize = { exact: 5 };
  expect(read(input).schedules.filter(s => s.length === 3)).toHaveLength(5);
});

it("explains invalid ranges, impossible loads and fixed schedules outside the bounds", () => {
  for (const [bounds, reason] of [
    [{ min: 8, target: 7, max: 8 }, /minimum/],
    [{ min: 9, target: 9, max: 9 }, /5 required courses and 3 eligible electives/],
    [{ min: 6, target: 6, max: 6 }, /student 0.*7/]
  ] as const) {
    const result = resolveConfig({ schools: [{ ...school, courseLoads: { "09": bounds } }] });
    expect(result.valid).toBe(false);
    expect(result.diagnostics[0]?.message).toMatch(reason);
  }
});

it("derives the academic load while independently allocating time, staffing and exported classes", () => {
  const input: SchoolConfig = {
    counts: { students: 4, teachers: 2 }, grades: ["09"],
    periodsPerDay: 2, scheduleConflictPolicy: "error", maxClassesPerTeacher: 1,
    courses: [
      { title: "English", sections: 1 },
      { title: "Homeroom", sections: 1, scheduled: false, countsTowardLoad: false },
      { title: "Advisory", sections: 1, requiresTeacher: false, countsTowardLoad: false }
    ]
  };
  const { classes, placements } = read(input);
  expect(classes[1]!.periods ?? []).toEqual([]);
  expect(placements.filter(e => e.role === "teacher").map(e => e.classSourcedId))
    .toEqual([classes[0]!.sourcedId, classes[1]!.sourcedId]);
  input.courses![2]!.includeInExport = false;
  const derived = { ...input, counts: { students: 4 }, staffing: "derived" as const };
  const baseline = unwrap(generateBaseline({ schools: [derived] }));
  expect(baseline.settings.schools[0]!.counts.teachers).toBe(2);
  expect(baseline.roster.files["classes.csv"]!.rows).toHaveLength(3);
  const { schedules } = read(input);
  expect(schedules).toEqual(Array(4).fill(["English", "Homeroom"]));
  expect(resolveConfig({ schools: [{ ...input, periodsPerDay: 1 }] }).valid).toBe(false);
});
