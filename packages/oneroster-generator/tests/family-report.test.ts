import { expect, it } from "vitest";
import { createDistrict, familyReport, type DistrictConfig, type Result } from "../src/index.js";
import sarah from "../examples/sarah.json" with { type: "json" };

function unwrap<T>(result: Result<T>): T {
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  return result.data;
}
it("counts Sarah once across her roles and four times across her children", () => {
  const report = familyReport(unwrap(createDistrict(sarah as DistrictConfig)).current);
  expect(report.counts).toMatchObject({
    students: 5, families: 1, adults: 1, pairs: 4, staffParents: 1,
    crossSchoolFamilies: 1, blendedFamilies: 1, studentsWithoutContacts: 1
  });
});

it("shows fallback gaps alongside normalized preferences and counts both siblings with different names", () => {
  const report = familyReport(unwrap(createDistrict({
    schools: [{ grades: ["03"], counts: { students: 2 } }],
    families: { mode: "realistic", gradeGapWeights: { 2: 5 }, familySizeWeights: { 2: 1 },
      sharedSurnameProbability: 0, hyphenatedSurnameProbability: 0 }
  })).current);
  expect(report.counts.studentsWithDifferingSiblingSurnames).toBe(2);
  expect(report.comparisons).toEqual(expect.arrayContaining([
    { group: "Grade gap", category: "2", requested: 1, observed: 0, count: 0, total: 1 },
    { group: "Grade gap", category: "0", requested: 0, observed: 1, count: 1, total: 1 }
  ]));
  expect(report.notes.join(" ")).toContain("grade gap");
});

it("explains why positive grade gap weights cannot all apply to one grade", () => {
  const report = familyReport(unwrap(createDistrict({
    schools: [{ grades: ["03"], counts: { students: 3 } }]
  })).current);
  expect(report.notes.join(" ")).toContain("one grade");
});
