import { expect, it } from "vitest";
import { createOneRoster } from "@nicelion/oneroster";
import { generateFileSet, resolveConfig } from "../src/index.js";

it("previews inherited allocations and adjusts only overridden courses", () => {
  const defaults = { counts: { classes: 5 }, courses: [{ title: "Drawing", subjects: ["Art"] }, { title: " " }] };
  expect(resolveConfig({ defaults, schools: [{}, { courses: [{}, { sections: 4 }] }] })).toMatchObject({
    valid: true, data: { schools: [
      { counts: { classes: 5, courses: 2 }, courses: [
        { title: "Drawing", subjects: ["Art"], sections: 3, terms: ["Fall Term"] },
        { title: "Course 2", subjects: ["Course 2"], sections: 2 }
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
    { title: "Drawing", subjects: ["Art", "Design"] }, { title: "Course 2", subjects: ["Course 2"] }
  ]);
  expect(parsed.data.files["classes.csv"]!.rows.map(row => row.courseSourcedId))
    .toEqual(Array(4).fill(courses[1]!.sourcedId));
});

it("diagnoses a school count that conflicts with its inherited course list", () => {
  expect(resolveConfig({ defaults: { courses: [{}, {}] }, schools: [{ counts: { courses: 1 } }] })).toMatchObject({
    valid: false, diagnostics: [{ code: "conflicting_input", path: "schools[0].counts.courses" }]
  });
});
