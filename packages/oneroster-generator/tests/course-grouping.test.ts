import { createOneRoster } from "@nicelion/oneroster";
import { expect, it } from "vitest";
import { generateBaseline, openDistrict, resolveConfig, type Result, type SchoolConfig } from "../src/index.js";

function unwrap<T>(result: Result<T>) {
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  return result.data;
}

function read(school: SchoolConfig) {
  const config = { seed: 96, schools: [school] };
  unwrap(resolveConfig(config));
  const baseline = unwrap(generateBaseline(config));
  expect(unwrap(openDistrict(JSON.parse(JSON.stringify(baseline)))).current).toEqual(baseline);
  const binding = createOneRoster({ version: "1.2" });
  const parsed = unwrap(binding.parse(unwrap(binding.write(baseline.roster, "zip"))));
  expect(binding.validate(parsed).valid).toBe(true);
  const { files } = parsed;
  const users = files["users.csv"]!.rows;
  return (title: string) => {
    const course = files["courses.csv"]!.rows.find(c => c.title === title)!;
    return files["classes.csv"]!.rows.filter(c => c.courseSourcedId === course.sourcedId).map(section =>
      files["enrollments.csv"]!.rows.filter(e => e.role === "student" && e.classSourcedId === section.sourcedId)
        .map(e => users.find(u => u.sourcedId === e.userSourcedId)!));
  };
}

it("combines classrooms for Science but keeps grade-specific Math", () => {
  const grades = ["03","04"];
  const sections = read({
    grades,
    populationSources: grades.map(grade => ({ grade, cohorts: { count: 2, size: 6 } })),
    courses: [
      { title: "Science", sections: 2, cohortSeats: [{ "03:0": 6, "04:0": 6 }, { "03:1": 6, "04:1": 6 }] },
      ...grades.map(grade => ({ title: "Math " + grade, grades: [grade], sections: 2, keepCohorts: true }))
    ]
  });
  const science = sections("Science");
  expect(science.map(s => s.length)).toEqual([12,12]);
  for (const grade of grades) {
    const math = sections("Math " + grade);
    expect(math.map(s => s.length)).toEqual([6,6]);
    expect(science.map(s => s.filter(u => u.grades?.[0] === grade))).toEqual(math);
  }
});

const split = {
  grades: ["07"],
  populationSources: [{ grade: "07", cohorts: { count: 1, size: 6 } }],
  courses: [{ title: "PE", sections: 2, cohortSeats: [{ "07:0": 3 }, { "07:0": 3 }] }],
  overrides: { students: [{ index: 0, sourcedId: "pinned", enrollments: [{ courseIndex: 0, sectionIndex: 1 }] }] }
};

it("splits a classroom around a pinned section", () => {
  const pe = read(split)("PE");
  expect(pe.map(s => s.length)).toEqual([3,3]);
  expect(pe[1]!.map(u => u.sourcedId)).toContain("pinned");
});

it("rejects lost students, conflicting settings, unknown cohorts and incompatible pins in preview", () => {
  for (const settings of [
    { cohortSeats: [{ "07:0": 2 }, { "07:0": 3 }] },
    { keepCohorts: true },
    { cohortSeats: [{ "07:0": 3 }, { "08:0": 3 }] },
    { cohortSeats: [{ "07:0": 6 }, {}] }
  ]) {
    const school = { ...split, courses: [{ ...split.courses[0]!, ...settings }] };
    expect(resolveConfig({ schools: [school] }).valid).toBe(false);
  }
});

it("redistributes 100 seventh graders from four Math classrooms into five independent Science sections", () => {
  const sections = read({
    grades: ["07"],
    populationSources: [{ grade: "07", cohorts: { count: 4, size: 25 } }],
    courses: [
      { title: "Math", settingsId: 1, sections: 4, keepCohorts: true, classSize: { exact: 25 } },
      { title: "Science", settingsId: 2, sections: 5, classSize: { exact: 20 } }
    ],
    enrollmentRequirements: [{ grade: "07", kind: "required", courseSettingsIds: [1,2] }]
  });
  const math = sections("Math");
  const science = sections("Science");
  expect(math.map(s => s.length)).toEqual([25,25,25,25]);
  expect(science.map(s => s.length)).toEqual([20,20,20,20,20]);
  expect(new Set(math.flat()).size).toBe(100);
  expect(new Set(science.flat())).toEqual(new Set(math.flat()));
  for (const group of science) {
    expect(math.filter(m => m.some(student => group.includes(student))).length).toBeGreaterThan(1);
  }
});
