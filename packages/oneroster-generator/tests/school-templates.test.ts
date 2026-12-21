import { expect, it } from "vitest";
import { listSchoolTemplates, generateBaseline, resolveConfig, resolveSchoolTemplate, type Result } from "../src/index.js";

function unwrap<T>(result: Result<T>) {
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  return result.data;
}

it("creates 576 students from four exact classrooms of 24 in every elementary grade", () => {
  const { school } = unwrap(resolveSchoolTemplate({
    template: "elementary", settingsId: 0, school: { classrooms: 4, classSize: 24 }
  }));
  const plan = unwrap(resolveConfig({ schools: [school] })).schools[0]!;
  expect(plan.grades).toEqual(["KG", "01", "02", "03", "04", "05"]);
  expect(plan.counts.students).toBe(576);
  const files = unwrap(generateBaseline({ schools: [school] })).roster.files;
  expect(files["enrollments.csv"]!.rows.filter(e => e.role === "student")).toHaveLength(3456);
});

it("mixes classroom and departmental grades and restores inherited values when overrides are cleared", () => {
  const input = {
    template: "k8" as const, settingsId: 3, grades: ["05", "06"],
    district: { classrooms: 4, classSize: 24, sectionSize: 25 },
    school: { classrooms: 2 },
    byGrade: { "06": { students: 101, sectionSize: 20 } },
    offerings: [{ grade: "06", subject: "Math", sections: 7 }],
    overrides: { students: [{ index: 0, grade: "05", sourcedId: "pinned" }] }
  };
  const { school, resolved } = unwrap(resolveSchoolTemplate(input));
  expect(resolved[0]).toMatchObject({ classrooms: { value: 2, source: "school" },
    classSize: { value: 24, source: "district" }, students: { value: 48, source: "derived" } });
  expect(resolved[1]!.offerings[0]).toMatchObject({ recommendedSections: 6, sections: { value: 7, source: "offering" } });
  expect(school.courses![0]!.keepCohorts).toBe(true);
  expect(school.courses![6]!.keepCohorts).toBe(false);
  const files = unwrap(generateBaseline({ schools: [school] })).roster.files;
  expect(files["users.csv"]!.rows.find(u => u.sourcedId === "pinned")?.grades).toEqual(["05"]);
  expect(files["users.csv"]!.rows.filter(u => u.grades?.includes("06"))).toHaveLength(101);
  const reset = unwrap(resolveSchoolTemplate({ ...input, school: {}, offerings: [], overrides: undefined }));
  expect(reset.resolved[0]!.classrooms).toEqual({ value: 4, source: "district" });
  expect(reset.resolved[1]!.offerings[0]!.sections).toEqual({ value: 6, source: "derived" });
  expect(reset.school.overrides).toBeUndefined();
});

it("varies inherited defaults by school and grade without disturbing explicit settings or offering identities", () => {
  expect(listSchoolTemplates().map(t => t.template)).toEqual(["elementary", "middle", "high", "k8", "k12", "custom"]);
  const input = { template: "custom" as const, settingsId: 9, grades: ["04", "05", "06"],
    variation: { seed: 29, percent: 15 }, byGrade: { "05": { classSize: 18 } } };
  const original = unwrap(resolveSchoolTemplate(input));
  expect(original.resolved[1]!.classSize).toEqual({ value: 18, source: "grade" });
  expect(original.resolved[0]!.classSize?.source).toBe("variation");
  expect(unwrap(resolveSchoolTemplate(JSON.parse(JSON.stringify(input))))).toEqual(original);
  const other = unwrap(resolveSchoolTemplate({ ...input, settingsId: 10 }));
  expect(original.resolved).not.toEqual(other.resolved);
  const reordered = unwrap(resolveSchoolTemplate({ ...input, grades: ["06", "05", "04"] }));
  expect(reordered.resolved.reverse()).toEqual(original.resolved);
  expect(reordered.school.courses!.find(c => c.title === "Math 04")).toEqual(original.school.courses![0]);
  expect(resolveSchoolTemplate({ ...input, grades: [] }).valid).toBe(false);
});
