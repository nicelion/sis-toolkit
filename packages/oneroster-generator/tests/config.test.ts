import { expect, it } from "vitest";
import { createOneRoster } from "@nicelion/oneroster";
import { generateFileSet, resolveConfig } from "../src/index.js";

it("resolves exactly the supplied schools, merging counts and replacing grades", () => {
  const result = resolveConfig({
    defaults: { grades: ["09", "10"], counts: { teachers: 1, students: 7 } },
    schools: [{ name: "North", sourcedId: "001", grades: ["11"], counts: { students: 0 } }]
  });
  expect(result).toMatchObject({
    valid: true, diagnostics: [], data: {
      seed: 42, schools: [{ name: "North", sourcedId: "001", grades: ["11"],
        counts: { students: 0, teachers: 1, admins: 2, parentsPerStudent: 2, courses: 6, classes: 12 } }]
    }
  });
});

it("locates invalid settings without echoing values or exposing partial data", () => {
  const invalid = resolveConfig({ defaults: { counts: { students: -1 } }, schools: [{ typo: "private" }] });
  expect(invalid.valid).toBe(false);
  expect(invalid).not.toHaveProperty("data");
  expect(JSON.stringify(invalid)).not.toContain("private");
  expect(invalid.diagnostics).toMatchObject([
    { code: "invalid_value", path: "defaults.counts.students" },
    { code: "unknown_key", path: "schools[0].typo" }
  ]);
  expect(resolveConfig({ schoolCount: 0, schools: [] })).toMatchObject({
    valid: false, diagnostics: [{ code: "conflicting_input", path: "schoolCount" }]
  });
});

it("generates count-based and explicit schools across districts with independent seeds", () => {
  const districts = [
    { district: { name: "Lake", sourcedId: "0001" }, schoolCount: 1, seed: 7 },
    { district: { name: "Town" }, schools: [{ name: "East", sourcedId: "002" }], seed: 22 }
  ];
  const result = generateFileSet({ districts });
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  const orgs = result.data.files["orgs.csv"]!.rows;
  expect(orgs).toMatchObject([
    { name: "Lake", sourcedId: "0001" }, { type: "school", parentSourcedId: "0001" },
    { name: "Town" }, { name: "East", sourcedId: "002" }
  ]);
  expect(orgs[3]!.parentSourcedId).toBe(orgs[2]!.sourcedId);
  const binding = createOneRoster({ version: "1.2" });
  const zip = binding.write(result.data, "zip");
  if (!zip.valid) throw Error(JSON.stringify(zip.diagnostics));
  expect(binding.parse(zip.data)).toMatchObject({ valid: true, data: { files: result.data.files } });
  generateFileSet({ seed: 32, schoolCount: 0 });
  expect(generateFileSet({ districts })).toEqual(result);
});

it("keeps unnamed organizations' explicit IDs and planned course details", () => {
  const result = generateFileSet({
    district: { sourcedId: "001" },
    calendar: { title: "Current Year" },
    idPrefixes: { student: "pupil" },
    schools: [{ sourcedId: "002", courses: [{ title: "Math", sections: 1 }], counts: { students: 1 } }]
  });
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  const files = result.data.files;
  expect(files["orgs.csv"]!.rows.map(row => row.sourcedId)).toEqual(["001", "002"]);
  expect(files["academicSessions.csv"]!.rows[0]?.title).toBe("Current Year");
  expect(files["classes.csv"]!.rows).toHaveLength(1);
  expect(files["users.csv"]!.rows.find(row => row.sourcedId === "pupil-1")).toBeDefined();
});

it("reports conflicting plans and invalid output options at the supplied paths", () => {
  expect(resolveConfig({ schools: [{ counts: { courses: 2 }, courses: [{}] }] })).toMatchObject({
    valid: false, diagnostics: [{ code: "conflicting_input", path: "schools[0].counts.courses" }]
  });
  expect(generateFileSet({ districts: [{ systemName: "A" }, { systemName: "B" }] })).toMatchObject({
    valid: false, diagnostics: [{ code: "conflicting_input", path: "districts[1].systemName" }]
  });
  expect(generateFileSet({}, { files: ["bad" as never] })).toMatchObject({
    valid: false, diagnostics: [{ code: "invalid_value", path: "files[0]" }]
  });
});
