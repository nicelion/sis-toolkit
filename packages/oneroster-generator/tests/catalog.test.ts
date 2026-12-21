import { createOneRoster } from "@nicelion/oneroster";
import { expect, it } from "vitest";
import { generateBaseline, openDistrict, resolveConfig, type DistrictConfig, type Result } from "../src/index.js";

function unwrap<T>(result: Result<T>) {
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  return result.data;
}

const district: DistrictConfig = {
  seed: 91,
  calendar: { startDate: "2025-08-01", endDate: "2026-06-30", terms: [
    { title: "Fall", startDate: "2025-08-01", endDate: "2025-12-20" },
    { title: "Spring", startDate: "2026-01-05", endDate: "2026-06-30" }
  ] },
  courseCatalog: [{ settingsId: 8, title: "Algebra I", grades: ["09"], instructionalCategory: "departmental-core" }],
  defaults: { counts: { students: 12, teachers: 3 }, coursesPerStudent: 1 },
  schools: [
    { sourcedId: "north", grades: ["09"], courses: [
      { catalogId: 8, sections: 2, terms: ["Fall"] },
      { title: "River Studies", subjects: ["Ecology"], instructionalCategory: "elective", sections: 1, terms: ["Spring"] }
    ] },
    { sourcedId: "south", grades: ["10"], courses: [
      { catalogId: 8, grades: ["10"], sections: 3, terms: ["Spring"], instructionalCategory: "intervention", subjects: ["Math Lab"] }
    ] }
  ]
};

it("offers Algebra I independently at two schools alongside a local course", () => {
  const plan = unwrap(resolveConfig(district));
  expect(plan.schools.map(s => s.courses)).toMatchObject([
    [{ catalogId: 8, title: "Algebra I", grades: ["09"], sections: 2, instructionalCategory: "departmental-core" },
      { title: "River Studies", instructionalCategory: "elective" }],
    [{ catalogId: 8, title: "Algebra I", grades: ["10"], sections: 3, instructionalCategory: "intervention", subjects: ["Math Lab"] }]
  ]);
  const baseline = unwrap(generateBaseline(district));
  expect(unwrap(openDistrict(JSON.parse(JSON.stringify(baseline)))).current).toEqual(baseline);
  const binding = createOneRoster({ version: "1.2" });
  const zip = unwrap(binding.write(baseline.roster, "zip"));
  const parsed = unwrap(binding.parse(zip));
  expect(binding.validate(parsed).valid).toBe(true);
  const courses = parsed.files["courses.csv"]!.rows;
  expect(courses).toMatchObject([
    { orgSourcedId: "north", title: "Algebra I", grades: ["09"] },
    { orgSourcedId: "north", title: "River Studies", subjects: ["Ecology"] },
    { orgSourcedId: "south", title: "Algebra I", grades: ["10"], subjects: ["Math Lab"] }
  ]);
  const [, fall, spring] = parsed.files["academicSessions.csv"]!.rows;
  expect(courses.map(c => parsed.files["classes.csv"]!.rows.filter(s => s.courseSourcedId === c.sourcedId)
    .map(s => s.termSourcedIds))).toEqual([
    [[fall!.sourcedId], [fall!.sourcedId]], [[spring!.sourcedId]], Array(3).fill([spring!.sourcedId])
  ]);
});

it("identifies a missing catalog reference before generating any records", () => {
  expect(generateBaseline({ defaults: { courses: [{ catalogId: 17 }] } })).toMatchObject({
    valid: false, diagnostics: [{ path: "defaults.courses[0].catalogId", message: expect.stringContaining("17") }]
  });
});

it("suggests SCED from title and respects school overrides", () => {
  const plan = unwrap(resolveConfig(district));
  expect(plan.schools[0]!.courses[0]).toMatchObject({ scedCode: "02052", subjects: ["Mathematics"] });
  expect(plan.schools[1]!.courses[0]).toMatchObject({ scedCode: "02052", subjects: ["Math Lab"] });
  const custom = structuredClone(district);
  Object.assign(custom.schools![1]!.courses![0]!, { scedCode: "02072", title: "Geometry Lab" });
  const baseline = unwrap(generateBaseline(custom));
  expect(baseline.roster.files["courses.csv"]!.rows[2]).toMatchObject({
    courseCode: "02072", title: "Geometry Lab", subjects: ["Math Lab"]
  });
});

it("limits district grade defaults to grades at the school and rejects an empty intersection", () => {
  const config: DistrictConfig = {
    courseCatalog: [{ settingsId: 1, title: "Math Lab", grades: ["09", "10"] }],
    defaults: { courses: [{ catalogId: 1 }] },
    schools: [{ grades: ["9"] }]
  };
  expect(unwrap(resolveConfig(config)).schools[0]!.courses[0]!.grades).toEqual(["9"]);
  expect(generateBaseline({ ...config, schools: [{ grades: ["06"] }] })).toMatchObject({
    valid: false, diagnostics: [expect.objectContaining({ code: "invalid_grade", path: "schools[0].courses[0].grades" })]
  });
});
