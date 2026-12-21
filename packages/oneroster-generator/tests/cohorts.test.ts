import { createOneRoster } from "@nicelion/oneroster";
import { expect, it } from "vitest";
import { generateBaseline, openDistrict, resolveConfig, type Result } from "../src/index.js";

function unwrap<T>(result: Result<T>) {
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  return result.data;
}

const elementary = {
  grades: ["03"],
  populationSources: [{ grade: "03", cohorts: { count: 4, size: 25 } }],
  courses: ["Math", "Science", "Reading", "History"].map((title, settingsId) =>
    ({ title, settingsId, sections: 4, keepCohorts: true }))
};

it("derives a grade from stable classrooms independent of staffing and course order", () => {
  const school = unwrap(resolveConfig({ schools: [elementary] })).schools[0]!;
  expect(school.counts.students).toBe(100);
  const cohorts = school.population!.cohorts!;
  expect(cohorts.map(c => c.id)).toEqual(["03:0", "03:1", "03:2", "03:3"]);
  expect(cohorts.map(c => c.students.length)).toEqual([25,25,25,25]);
  const edited = { ...elementary, counts: { teachers: 7 }, courses: elementary.courses.slice(1).reverse() };
  expect(unwrap(resolveConfig({ schools: [edited] })).schools[0]!.population!.cohorts).toEqual(cohorts);
});

it("repeats four classroom rosters in four subjects without a homeroom in the bulk ZIP", () => {
  const baseline = unwrap(generateBaseline({ seed: 93, schools: [elementary] }));
  expect(unwrap(openDistrict(JSON.parse(JSON.stringify(baseline)))).current).toEqual(baseline);
  const binding = createOneRoster({ version: "1.2" });
  const parsed = unwrap(binding.parse(unwrap(binding.write(baseline.roster, "zip"))));
  expect(binding.validate(parsed).valid).toBe(true);
  const classes = parsed.files["classes.csv"]!.rows;
  const students = parsed.files["users.csv"]!.rows.filter(u => u.grades?.includes("03"));
  const seats = parsed.files["enrollments.csv"]!.rows.filter(e => e.role === "student");
  expect(students).toHaveLength(100);
  expect(classes).toHaveLength(16);
  expect(seats).toHaveLength(400);
  const rosters = classes.map(c => seats.filter(e => e.classSourcedId === c.sourcedId).map(e => e.userSourcedId).sort());
  expect(rosters.every(group => group.length === 25)).toBe(true);
  expect(new Set(rosters.flat())).toEqual(new Set(students.map(u => u.sourcedId)));
  const subjects = parsed.files["courses.csv"]!.rows.map(course =>
    rosters.filter((_, i) => classes[i]!.courseSourcedId === course.sourcedId));
  expect(subjects).toHaveLength(4);
  expect(subjects[0]).toHaveLength(4);
  for (const subject of subjects) expect(subject).toEqual(subjects[0]);
});

it("uses each classroom size override once, including with a constrained timetable", () => {
  const school = { ...elementary, periodsPerDay: 2,
    populationSources: [{ grade: "03", cohorts: { count: 4, size: 25, sizeOverrides: { 1: 21, 2: 28 } } }] };
  const plan = unwrap(resolveConfig({ schools: [school] })).schools[0]!;
  expect(plan.counts.students).toBe(99);
  expect(plan.population!.cohorts!.map(c => c.students.length)).toEqual([25,21,28,25]);
  const { files } = unwrap(generateBaseline({ schools: [school] })).roster;
  const seats = files["enrollments.csv"]!.rows.filter(e => e.role === "student");
  const sizes = files["classes.csv"]!.rows.map(c => seats.filter(e => e.classSourcedId === c.sourcedId).length);
  expect(sizes.sort()).toEqual([21,21,21,21,25,25,25,25,25,25,25,25,28,28,28,28]);
});

it("rejects conflicting pins, unavailable classrooms and incompatible section sizes during preview", () => {
  const course = elementary.courses[0]!;
  for (const school of [
    { ...elementary, courses: [{ ...course, sections: 3 }] },
    { ...elementary, courses: [{ ...course, classSize: { exact: 24 } }] },
    { ...elementary, courses: [{ ...course, classSize: { min: 26, max: 30 } }] },
    { ...elementary, overrides: { students: [{ index: 0, enrollments: [{ courseIndex: 0, sectionIndex: 1 }] }] },
      courses: [course] },
    { ...elementary, populationSources: [{ grade: "03", cohorts: { count: 4, size: 25, sizeOverrides: { 4: 28 } } }] }
  ]) {
    expect(resolveConfig({ schools: [school] }).valid).toBe(false);
  }
});
