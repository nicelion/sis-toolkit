import { expect, it } from "vitest";
import { createOneRoster } from "@nicelion/oneroster";
import { getSubjectArea } from "@nicelion/sced-utils";
import { getCourse, listCourses } from "@nicelion/sced-utils/courses/all";
import { sealSnapshot } from "../src/snapshot.js";
import { generateBaseline, generateFileSet, openDistrict, resolveConfig } from "../src/index.js";

it("previews inherited allocations and adjusts only overridden courses", () => {
  const defaults = { counts: { classes: 5 }, courses: [{ title: "Drawing", subjects: ["Art"] }, { title: " " }] };
  expect(resolveConfig({ defaults, schools: [{}, { courses: [{}, { sections: 4 }] }] })).toMatchObject({
    valid: true, data: { schools: [
      { counts: { classes: 5, courses: 2 }, courses: [
        { title: "Drawing", subjects: ["Art"], sections: 3, terms: ["Fall Term"] },
        { scedCode: expect.stringMatching(/^\d{5}$/), sections: 2 }
      ] },
      { counts: { classes: 7 }, courses: [{ sections: 3 }, { sections: 4 }] }
    ] }
  });
});

it("rejects a positive target without courses while allowing an empty schedule", () => {
  for (const school of [{ courses: [] }, { counts: { courses: 0 } }]) {
    expect(generateFileSet({ schools: [school] })).toMatchObject({
      valid: false, diagnostics: [{ code: "classes_without_courses", path: "schools[0].counts.classes" }]
    });
  }
  expect(generateFileSet({ schools: [{ courses: [], counts: { classes: 0 } }] }).valid).toBe(true);
});

it("keeps zero-section courses and round-trips the planned sections and subjects", () => {
  const config = { schools: [{ counts: { classes: 5 }, courses: [
    { title: "Drawing", subjects: ["Art", "Design"], sections: 0 }, { sections: 4 }
  ] }] };
  const result = generateFileSet(config);
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  const binding = createOneRoster({ version: "1.2" });
  const written = binding.write(result.data);
  if (!written.valid) throw Error(JSON.stringify(written.diagnostics));
  const parsed = binding.parse(written.data);
  if (!parsed.valid) throw Error(JSON.stringify(parsed.diagnostics));
  const courses = parsed.data.files["courses.csv"]!.rows;
  expect(courses).toMatchObject([
    { title: "Drawing", subjects: ["Art", "Design"] }, { courseCode: expect.stringMatching(/^\d{5}$/) }
  ]);
  expect(parsed.data.files["classes.csv"]!.rows.map(row => row.courseSourcedId))
    .toEqual(Array(4).fill(courses[1]!.sourcedId));
});

it("diagnoses a school count that conflicts with its inherited course list", () => {
  expect(resolveConfig({ defaults: { courses: [{}, {}] }, schools: [{ counts: { courses: 1 } }] })).toMatchObject({
    valid: false, diagnostics: [{ code: "conflicting_input", path: "schools[0].counts.courses" }]
  });
});

it("samples SCED codes without replacement per school and repeats deterministically", () => {
  const count = listCourses().length;
  function codes(seed: number) {
    const result = resolveConfig({ seed, defaults: { counts: { courses: count + 1 } } });
    if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
    return result.data.schools.map(s => s.courses.map(c => c.scedCode));
  }
  const [first, second] = codes(42);
  expect(new Set(first!.slice(0, count))).toEqual(new Set(listCourses().map(c => c.code)));
  expect(first!.slice(0, count)).toContain(first![count]);
  expect(first![count]).toMatch(/^\d{5}$/);
  expect(first).not.toEqual(second);
  expect(codes(42)[0]).toEqual(first);
  expect(codes(99)[0]).not.toEqual(first);
});

it.each(["bulk", "delta"] as const)("writes linked SCED courses, classes and enrollments in %s", mode => {
  const config = { seed: 42, schools: [{ counts: { students: 1, teachers: 1, parentsPerStudent: 0 },
    courses: [{ sections: 2 }, { title: " ", subjects: ["Mathematics"], sections: 1 },
      { subjects: ["Physical, Health, and Safety Education"], sections: 1 }] }] };
  const preview = resolveConfig(config);
  if (!preview.valid) throw Error(JSON.stringify(preview.diagnostics));
  const result = generateFileSet(config, { mode });
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  const csv = createOneRoster({ version: "1.2" });
  const zipped = csv.write(result.data, "zip");
  if (!zipped.valid) throw Error(JSON.stringify(zipped.diagnostics));
  const read = csv.parse(zipped.data);
  if (!read.valid) throw Error(JSON.stringify(read.diagnostics));
  const files = read.data.files;
  const courses = files["courses.csv"]!.rows;
  expect(courses).toHaveLength(3);
  expect(courses[1]!.subjectCodes).toEqual(["02"]);
  expect(courses[2]!.subjectCodes).toEqual(["08"]);
  for (const [i, row] of courses.entries()) {
    const code = preview.data.schools[0]!.courses[i]!.scedCode!;
    const area = getSubjectArea(code)!;
    expect(row).toMatchObject({ courseCode: code, title: getCourse(code)!.title,
      subjects: [area.name.replaceAll(",", "")], subjectCodes: [area.code] });
    const sections = files["classes.csv"]!.rows.filter(c => c.courseSourcedId === row.sourcedId);
    expect(sections).toHaveLength(i === 0 ? 2 : 1);
    for (const section of sections) {
      expect(section).toMatchObject({ subjects: row.subjects, subjectCodes: row.subjectCodes });
      expect(section.title.startsWith(row.title + " ")).toBe(true);
      const enrolled = files["enrollments.csv"]!.rows.filter(e => e.classSourcedId === section.sourcedId);
      expect(enrolled.map(e => e.role).sort()).toEqual(["student", "teacher"]);
    }
  }
});

it("keeps local course titles and subjects independent of catalog defaults", () => {
  const result = generateBaseline({ schools: [{ courses: [
    { title: "The Art of Maps" }, { title: "Land, Sea and Sky" },
    { title: "Studio", subjects: ["Art", "Design"] }, {}, { subjects: ["Local Studies"] }
  ] }] });
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  expect(result.data.roster.files["courses.csv"]!.rows).toMatchObject([
    { title: "The Art of Maps", subjects: ["The Art of Maps"], courseCode: "C-001" },
    { title: "Land, Sea and Sky", subjects: [] },
    { title: "Studio", subjects: ["Art", "Design"] },
    { courseCode: expect.stringMatching(/^\d{5}$/) },
    { subjects: ["Local Studies"] }
  ]);
  expect(openDistrict(JSON.parse(JSON.stringify(result.data))).valid).toBe(true);
});

it("opens saved plans with the former defaults without changing their records or revision", () => {
  const result = generateBaseline({ schools: [{ counts: { courses: 1, classes: 0, students: 0 } }] });
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  const previous = structuredClone(result.data);
  const plan = previous.settings.schools[0]!.courses[0]!;
  delete plan.scedCode;
  plan.title = "English Language Arts";
  plan.subjects = [plan.title];
  Object.assign(previous.roster.files["courses.csv"]!.rows[0]!, {
    title: plan.title, subjects: plan.subjects, courseCode: "C-001", subjectCodes: ["SUB-1-1"]
  });
  const saved = sealSnapshot(previous);
  const reopened = openDistrict(saved);
  if (!reopened.valid) throw Error(JSON.stringify(reopened.diagnostics));
  expect(reopened.data.current).toEqual(saved);
  plan.title = "Unexpected change";
  expect(openDistrict(sealSnapshot(previous)).valid).toBe(false);
});
