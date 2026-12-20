import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import { createOneRoster } from "@nicelion/oneroster";
import { createDistrict, resolveConfig, openDistrict, type Result } from "../src/index.js";

function unwrap<T>(result: Result<T>): T {
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  return result.data;
}

const schools = [
  { grades: ["02"], counts: { students: 2 } },
  { grades: ["06"], counts: { students: 1 } }
];

it("reopens a shared family and exports a single parent with a role at each school", () => {
  const original = unwrap(createDistrict({
    schools, families: { mode: "realistic", staffParents: 0, familySizeWeights: { 3: 1 }, compositionWeights: { singleParent: 1 }, studentsWithoutContacts: 0 }
  })).current;
  const saved = unwrap(openDistrict(JSON.parse(JSON.stringify(original)))).current;
  expect(saved).toEqual(original);
  expect(saved.settings.families?.mode).toBe("realistic");
  const children = ["student-1", "student-2", "student-3"];
  expect(saved.families).toMatchObject([{
    id: "family-1", composition: "singleParent", studentIds: children, adultIds: ["parent-1"],
    relationships: children.map(studentId => ({ studentId, adultId: "parent-1", relationship: "parent", guardian: true, role: "parent" }))
  }]);
  const csv = createOneRoster({ version: "1.2" });
  const zip = unwrap(csv.write(saved.roster, "zip"));
  expect(csv.validate(zip).valid).toBe(true);
  const { files } = unwrap(csv.parse(zip));
  const users = files["users.csv"]!.rows;
  expect(users.filter(row => row.sourcedId === "parent-1")).toMatchObject([{ agentSourcedIds: children }]);
  expect(users.filter(row => children.includes(row.sourcedId))).toMatchObject(
    ["02", "02", "06"].map(grade => ({ grades: [grade], agentSourcedIds: ["parent-1"] })));
  expect(files["roles.csv"]!.rows.filter(row => row.role === "parent")).toMatchObject(
    ["school-1", "school-2"].map(orgSourcedId => ({ userSourcedId: "parent-1", orgSourcedId })));
});

it("respects a school parent count of zero, legacy defaults elsewhere and no contacts mode", () => {
  const legacy = unwrap(createDistrict({ schools: [schools[0]!, { counts: { students: 1, parentsPerStudent: 0 } }] })).current;
  expect(legacy.settings.families?.mode).toBe("fixed");
  expect(legacy.roster.files["roles.csv"]!.rows.filter(row => row.role === "parent")).toHaveLength(4);
  const none = unwrap(createDistrict({ schools, families: { mode: "none" } })).current;
  expect(none.families).toEqual([]);
  expect(none.roster.files["roles.csv"]!.rows.some(row => row.role === "parent")).toBe(false);
});

it("opens a pre-family snapshot without changing its hash or assuming sibling groups", () => {
  const snapshot = unwrap(createDistrict({ schools, defaults: { counts: { parentsPerStudent: 2 } } })).current;
  const legacy = JSON.parse(JSON.stringify(snapshot));
  delete legacy.families;
  delete legacy.config.defaults;
  delete legacy.settings.families;
  delete legacy.revisionId;
  legacy.revisionId = createHash("sha256").update(JSON.stringify(legacy)).digest("hex");
  expect(unwrap(openDistrict(legacy)).current).toEqual(legacy);
});

it("rejects duplicate primary membership even in an otherwise intact revision", () => {
  const saved = JSON.parse(JSON.stringify(unwrap(createDistrict({ schools })).current));
  saved.families[0].studentIds.push("student-1");
  delete saved.revisionId;
  saved.revisionId = createHash("sha256").update(JSON.stringify(saved)).digest("hex");
  expect(openDistrict(saved)).toMatchObject({ valid: false, diagnostics: [{ path: "families" }] });
});

it("resolves presets before caller overrides and bounds only automatic groups", () => {
  const generate = (preset: "minimal" | "complex" | "realistic") => unwrap(createDistrict({
    schools, families: { mode: "realistic", preset, familySizeWeights: { 3: 1 }, maxChildren: 1, maxAdults: 1, staffParents: 0 }
  })).current;
  const complex = generate("complex");
  expect(complex.settings.families).toMatchObject({ preset: "complex", staffParents: 0, maxChildren: 1, maxAdults: 1 });
  expect(complex.families).toHaveLength(3);
  expect(complex.families!.every(group => group.adultIds.length <= 1)).toBe(true);
  const simple = generate("minimal");
  expect(simple.settings.families?.overlappingAdults).toBe(0);
  expect(generate("realistic").settings.families).toMatchObject({ overlappingAdults: 0.03, compositionWeights: { blended: 12 } });
});

it("opens realistic snapshots saved before presets without changing their revision IDs", () => {
  const saved = JSON.parse(JSON.stringify(unwrap(createDistrict({ schools })).current));
  for (const key of ["preset", "maxChildren", "maxAdults", "compositionWeights", "overlappingAdults", "staffParents", "studentsWithoutContacts"])
    delete saved.settings.families[key];
  delete saved.revisionId;
  saved.revisionId = createHash("sha256").update(JSON.stringify(saved)).digest("hex");
  expect(unwrap(openDistrict(saved)).current).toEqual(saved);
});

it("isolates nested family weights between resolutions", () => {
  for (const preset of ["realistic", "minimal", "complex"] as const) {
    const resolve = () => unwrap(resolveConfig({ families: { mode: "realistic", preset } })).families!;
    const first = resolve();
    const value = first.familySizeWeights![1];
    first.familySizeWeights![1] = 999;
    expect(resolve().familySizeWeights![1]).toBe(value);
  }
});
