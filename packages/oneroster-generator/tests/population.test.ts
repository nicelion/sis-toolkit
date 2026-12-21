import { createOneRoster } from "@nicelion/oneroster";
import { expect, it } from "vitest";
import { generateBaseline, openDistrict, resolveConfig, type DistrictConfig, type Result } from "../src/index.js";

function unwrap<T>(result: Result<T>) {
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  return result.data;
}

it("counts distinct ninth graders from math alone beside a student-driven school", () => {
  const district: DistrictConfig = { schools: [
    { grades: ["09"], populationSources: [{ grade: "09", courseSettingsIds: [1, 2] }],
      courses: [
        { settingsId: 1, title: "Algebra I", sections: 6, classSize: { exact: 25 } },
        { settingsId: 2, title: "Geometry", sections: 2, classSize: { exact: 25 } },
        { settingsId: 3, title: "English I", sections: 8, classSize: { exact: 25 } }
      ] },
    { grades: ["08"], counts: { students: 7 } }
  ] };
  const plan = unwrap(resolveConfig(district));
  expect(plan.schools.map(s => s.counts.students)).toEqual([200, 7]);
  expect(plan.schools[0]!.population?.totals).toEqual([
    { grade: "09", students: 200, contributions: [
      { courseSettingsId: 1, students: 150, sectionSizes: [25,25,25,25,25,25] },
      { courseSettingsId: 2, students: 50, sectionSizes: [25,25] }
    ] }
  ]);
  const baseline = unwrap(generateBaseline(district));
  expect(unwrap(openDistrict(JSON.parse(JSON.stringify(baseline)))).current).toEqual(baseline);
  const binding = createOneRoster({ version: "1.2" });
  const parsed = unwrap(binding.parse(unwrap(binding.write(baseline.roster, "zip"))));
  expect(binding.validate(parsed).valid).toBe(true);
  const users = parsed.files["users.csv"]!.rows;
  expect(users.filter(u => u.grades?.includes("09"))).toHaveLength(200);
  expect(users.filter(u => u.grades?.includes("08"))).toHaveLength(7);
});

const mixed = {
  grades: ["09", "10"],
  populationSources: [{ grade: "09", courseSettingsIds: [4] }, { grade: "10", courseSettingsIds: [4] }],
  courses: [{ settingsId: 4, title: "Studio", sections: 2, classSize: { exact: 10 }, grades: ["09","10"] }]
};

it("requires one unambiguous source per grade", () => {
  for (const school of [
    mixed,
    { ...mixed, populationSources: [mixed.populationSources[0]!] },
    { ...mixed, populationSources: [...mixed.populationSources, mixed.populationSources[0]!] },
    { ...mixed, populationSources: [{ grade: "09", courseSettingsIds: [99] }] },
    { ...mixed, courses: [{ ...mixed.courses[0], gradeAllocations: { "09": 15, "10": 6 } }] }
  ]) {
    expect(resolveConfig({ schools: [school] })).toMatchObject({ valid: false,
      diagnostics: expect.arrayContaining([expect.objectContaining({ code: "invalid_population" })]) });
  }
});

it("preserves mixed-grade allocations through family and individual reservations", () => {
  const baseline = unwrap(generateBaseline({
    schools: [{ ...mixed, overrides: { students: [{ index: 0, grade: "10" }] },
      courses: [{ ...mixed.courses[0], gradeAllocations: { "09": 17, "10": 3 } }] }],
    families: { mode: "realistic", explicit: [{
      id: "family", composition: "singleParent",
      students: [{ schoolIndex: 0, grade: "10", sourcedId: "ava" }],
      adults: [{ sourcedId: "jo" }],
      relationships: [{ studentId: "ava", adultId: "jo", relationship: "mother", guardian: true }]
    }] }
  }));
  const users = baseline.roster.files["users.csv"]!.rows;
  expect(users.filter(u => u.grades?.includes("09"))).toHaveLength(17);
  expect(users.filter(u => u.grades?.includes("10"))).toHaveLength(3);
  expect(users.find(u => u.sourcedId === "ava")?.grades).toEqual(["10"]);
});

it("replays seeded variation around a target average and inside a range", () => {
  function sizes(seed: number) {
    const school = unwrap(resolveConfig({ seed, schools: [{
      grades: ["07"], populationSources: [{ grade: "07", courseSettingsIds: [2, 3] }],
      courses: [
        { title: "Math A", settingsId: 2, sections: 7, classSize: { target: 20 } },
        { title: "Math B", settingsId: 3, sections: 6, classSize: { min: 14, max: 18 } }
      ]
    }] })).schools[0]!;
    return school.population!.totals[0]!.contributions.map(c => c.sectionSizes);
  }
  const first = sizes(123);
  expect(first).toEqual(sizes(123));
  expect(first).not.toEqual(sizes(456));
  expect(new Set(first[0]).size).toBeGreaterThan(1);
  expect(first[0]!.reduce((a,b) => a+b)).toBe(140);
  expect(first[1]!.every(n => n >= 14 && n <= 18)).toBe(true);
});
