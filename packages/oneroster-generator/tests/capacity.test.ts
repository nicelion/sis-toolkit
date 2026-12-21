import { createOneRoster } from "@nicelion/oneroster";
import { expect, it } from "vitest";
import { previewGeneration, generateBaseline, resolveConfig, type SchoolConfig } from "../src/index.js";

const school: SchoolConfig = {
  name: "Central", grades: ["09"], counts: { students: 125 },
  maxClassSize: 30,
  courses: [{ settingsId: 7, title: "Biology", sections: 4 }],
  enrollmentRequirements: [{ kind: "required", grade: "09", courseSettingsIds: [7] }]
};

it("explains Biology's five missing seats before committing a baseline", () => {
  const input = { schools: [school] };
  for (const result of [previewGeneration(input), resolveConfig(input), generateBaseline(input)]) {
    expect(result).toMatchObject({ valid: false, diagnostics: [{
      severity: "error", code: "class_capacity", path: "schools[0].courses[0].sections",
      expected: 125, actual: 120, missingSeats: 5, courseSettingsId: 7,
      message: expect.stringContaining("Biology"),
      proposedChanges: [
        { policy: "add-sections", sections: 5 },
        { policy: "overfill", largestClass: 32 },
        { policy: "skip", unplaced: 5 }
      ]
    }] });
  }
});

it.each([
  ["add-sections", [25, 25, 25, 25, 25]],
  ["overfill", [31, 31, 31, 32]],
  ["skip", [30, 30, 30, 30]]
] as const)("reports the %s remedy and exports the reviewed placements", (classSizePolicy, sizes) => {
  const input = { schools: [{ ...school, classSizePolicy }] };
  const preview = resolveConfig(input);
  const baseline = generateBaseline(input);
  for (const result of [preview, baseline]) {
    expect(result).toMatchObject({ valid: true, diagnostics: [{
      severity: "warning", code: "class_capacity", appliedPolicy: classSizePolicy, missingSeats: 5
    }] });
  }
  if (!preview.valid || !baseline.valid) throw Error("Expected a valid plan");
  expect(preview.data.schools[0]!.counts.classes).toBe(sizes.length);
  const csv = createOneRoster({ version: "1.2" });
  const zip = csv.write(baseline.data.roster, "zip");
  if (!zip.valid) throw Error("Expected a ZIP");
  const parsed = csv.parse(zip.data);
  if (!parsed.valid) throw Error("Expected a readable ZIP");
  expect(csv.validate(parsed.data).valid).toBe(true);
  const files = parsed.data.files;
  const students = files["enrollments.csv"]!.rows.filter(e => e.role === "student");
  expect(files["classes.csv"]!.rows.map(c =>
    students.filter(e => e.classSourcedId === c.sourcedId).length).sort()).toEqual(sizes);
});

it("blocks only warnings selected by diagnostic code", () => {
  const schools = [{ ...school, classSizePolicy: "skip" as const }];
  expect(resolveConfig({ schools, strictWarnings: ["another_warning"] }).valid).toBe(true);
  const input = { schools, strictWarnings: ["class_capacity"] };
  for (const result of [previewGeneration(input), resolveConfig(input), generateBaseline(input)]) {
    expect(result).toMatchObject({ valid: false, diagnostics: [{
      severity: "error", code: "class_capacity", missingSeats: 5
    }] });
  }
});
