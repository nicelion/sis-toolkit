import sarah from "../examples/sarah.json" with { type: "json" };
import { generateStudents, type DistrictConfig } from "../src/index.js";

import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import { createOneRoster, type AuthoredFileSet } from "@nicelion/oneroster";
import { createDistrict, importBaseline, openDistrict, type Result, type FamilySettings } from "../src/index.js";

function unwrap<T>(result: Result<T>) {
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  return result.data;
}

const csv = createOneRoster({ version: "1.2" });
function roundTrip(roster: AuthoredFileSet) {
  expect(csv.validate(roster).valid).toBe(true);
  const zip = unwrap(csv.write(roster, "zip"));
  expect(csv.validate(zip).valid).toBe(true);
  return unwrap(csv.parse(zip));
}

function baseline(metadata?: FamilySettings["metadata"]) {
  return unwrap(createDistrict({
    schools: [{ grades: ["03"], counts: { students: 12 } }],
    families: { mode: "realistic", compositionWeights: { singleParent: 1 },
      studentsWithoutContacts: 0, overlappingAdults: 1, metadata }
  })).current;
}

const labels = "metadata.familyRelationships";
const ids = "metadata.familyIds";

it("exports labels by linked adult ID and overlapping memberships only on request", () => {
  const standard = roundTrip(baseline().roster);
  expect(standard.files["users.csv"]!.rows.every(user => !(labels in user || ids in user))).toBe(true);
  const saved = baseline({ relationships: true, ids: true });
  const users = roundTrip(saved.roster).files["users.csv"]!.rows;
  const parent = users.find(user => user[ids] && JSON.parse(String(user[ids])).length > 1)!;
  expect(parent[labels]).toBeUndefined();
  for (const familyId of JSON.parse(String(parent[ids]))) {
    const student = users.find(user => user[ids] === JSON.stringify([familyId]) && user[labels])!;
    expect(JSON.parse(String(student[labels]))).toEqual({ [parent.sourcedId]: "parent" });
  }
});

it("imports only supplied family boundaries, leaving unspecified details unknown", () => {
  for (const metadata of [{}, { relationships: true }, { ids: true }, { relationships: true, ids: true }]) {
    const original = baseline(metadata);
    const parsed = roundTrip(original.roster);
    const imported = unwrap(openDistrict(unwrap(importBaseline(parsed, {})))).current;
    expect(roundTrip(imported.roster).files).toEqual(parsed.files);
    if (!metadata.ids) {
      expect(imported.families).toBeUndefined();
      continue;
    }
    expect(imported.families).toHaveLength(original.families!.length);
    for (const family of original.families!) {
      const restored = imported.families!.find(f => f.id === family.id)!;
      expect(restored.composition).toBeUndefined();
      expect(restored.adultIds).toEqual(family.adultIds);
      expect(new Set(restored.studentIds)).toEqual(new Set(family.studentIds));
      expect(restored.relationships).toEqual(restored.studentIds.map(studentId => ({
        studentId, adultId: family.adultIds[0], role: "parent", ...(metadata.relationships ? { relationship: "parent" } : {})
      })));
    }
  }
});

it("repairs shared IDs in the snapshot, bulk and delta, then removes the adult explicitly", () => {
  const original = baseline({ relationships: true, ids: true });
  for (const source of [original, unwrap(importBaseline(roundTrip(original.roster), {}))]) {
    const district = unwrap(openDistrict(source));
    const adult = source.families![0]!.adultIds[0]!;
    const children = source.roster.files["users.csv"]!.rows.find(user => user.sourcedId === adult)!.agentSourcedIds!;
    const replaced = unwrap(district.apply({
      effectiveDate: "2025-09-01", modifiedAt: "2025-09-01T12:00:00.000Z",
      operations: [{ kind: "replace-user-id", userId: adult, newSourcedId: "replacement", receiverExpectation: "Recognize the replacement adult" }]
    }));
    const removed = unwrap(district.apply({
      effectiveDate: "2025-09-02", modifiedAt: "2025-09-02T12:00:00.000Z",
      operations: [{ kind: "delete", file: "users.csv", sourcedId: "replacement" }]
    }));
    for (const [before, after, retired, expected] of [
      [source, replaced, adult, { replacement: "parent" }],
      [replaced, removed, "replacement", {}]
    ] as const) {
      expect(after.families!.some(f => f.adultIds.includes(retired) ||
        f.relationships.some(pair => pair.adultId === retired))).toBe(false);
      const bulk = roundTrip(after.roster);
      const delta = roundTrip(unwrap(unwrap(openDistrict(after)).deltaSince(before)));
      expect(delta.files["users.csv"]!.rows).toContainEqual(expect.objectContaining({ sourcedId: retired, status: "tobedeleted" }));
      for (const roster of [bulk, delta]) {
        for (const child of children) {
          const row = roster.files["users.csv"]!.rows.find(user => user.sourcedId === child)!;
          expect(JSON.parse(String(row[labels]))).toEqual(expected);
          expect(row.agentSourcedIds ?? []).toEqual(Object.keys(expected));
        }
      }
    }
  }
});

it("rejects labels for unlinked users without dropping unrelated vendor metadata", () => {
  const roster = structuredClone(baseline({ relationships: true }).roster);
  const user = roster.files["users.csv"]!.rows.find(user => user[labels])!;
  user["metadata.vendor"] = "unchanged";
  expect(unwrap(importBaseline(roster, {})).roster.files["users.csv"]!.rows).toContainEqual(user);
  user[labels] = JSON.stringify({ missing: "uncle" });
  expect(importBaseline(roster, {})).toMatchObject({ valid: false, diagnostics: [{ code: "invalid_family_metadata" }] });
});

it("rejects a saved roster whose relationship label contradicts the family", () => {
  const saved = JSON.parse(JSON.stringify(baseline({ relationships: true })));
  const user = saved.roster.files["users.csv"].rows.find((row: Record<string, string>) => row[labels]);
  user[labels] = JSON.stringify({ [user.agentSourcedIds[0]]: "uncle" });
  delete saved.revisionId;
  saved.revisionId = createHash("sha256").update(JSON.stringify(saved)).digest("hex");
  expect(openDistrict(saved)).toMatchObject({ valid: false, diagnostics: [{ path: "families" }] });
});

const date = { effectiveDate: "2025-10-01", modifiedAt: "2025-10-01T12:00:00.000Z" };
function importedSarah(metadata: FamilySettings["metadata"]) {
  const config = structuredClone(sarah) as DistrictConfig;
  config.families!.metadata = metadata;
  return unwrap(openDistrict(unwrap(importBaseline(roundTrip(unwrap(createDistrict(config)).current.roster), {}))));
}

it("repairs supplied labels and ends the last school responsibility after ZIP import", () => {
  const district = importedSarah({ relationships: true, ids: true });
  const after = unwrap(district.apply({ ...date, operations: [
    { kind: "remove-family-link", studentId: "noah", adultId: "sarah" }
  ] }));
  const parsed = roundTrip(after.roster);
  expect(parsed.files["users.csv"]!.rows.find(row => row.sourcedId === "noah")![labels]).toBe("{}");
  expect(parsed.files["roles.csv"]!.rows.find(row => row.role === "guardian")!.endDate).toBe(date.effectiveDate);
  expect(importBaseline(parsed, { families: { staffParents: 0 } }).valid).toBe(true);
});

it("uses the first imported sibling's known contacts and rejects an ambiguous template", () => {
  const scenario = { ...date, operations: [generateStudents({ school: "lincoln", count: 1,
    family: { strategy: "existing", familyId: "lee" }, overrides: [{ index: 0, sourcedId: "new" }] })] };
  const after = unwrap(importedSarah({ ids: true, relationships: true }).apply(scenario));
  expect(after.families![0]!.relationships.find(row => row.studentId === "new")).toEqual({
    studentId: "new", adultId: "sarah", relationship: "mother", role: "parent"
  });
  const district = importedSarah({ ids: true });
  expect(district.apply(scenario).valid).toBe(false);
  expect(district.apply({ ...date, operations: [{ kind: "remove-family-link", studentId: "emma", adultId: "sarah" }] }).valid).toBe(false);
});

it("assigns the first known primary family explicitly while leaving unrelated contacts unspecified", () => {
  const district = importedSarah({});
  const after = unwrap(district.apply({ ...date, operations: [
    { kind: "set-family-link", familyId: "known", studentId: "emma", adultId: "sarah", relationship: "mother", guardian: true },
    { kind: "link-sibling", studentId: "mia", siblingId: "emma" }
  ] }));
  expect(after.families).toEqual([{ id: "known", studentIds: ["emma", "mia"], adultIds: ["sarah"],
    relationships: [{ studentId: "emma", adultId: "sarah", relationship: "mother", guardian: true, role: "parent" }] }]);
  expect(after.roster.files["users.csv"]!.rows.find(row => row.sourcedId === "noah")!.agentSourcedIds).toEqual(["sarah"]);
});

it("preserves supplied extensions on new contacts when the district is exported and opened again", () => {
  const district = importedSarah({ ids: true, relationships: true });
  const after = unwrap(district.apply({ ...date, operations: [
    generateStudents({ school: "lincoln", count: 1, family: { strategy: "existing", familyId: "lee" },
      overrides: [{ index: 0, sourcedId: "new" }] })
  ] }));
  const restored = unwrap(importBaseline(roundTrip(after.roster), {}));
  expect(restored.families![0]!.relationships).toContainEqual(expect.objectContaining({
    studentId: "new", adultId: "sarah", relationship: "mother"
  }));
});

it("requires a role choice before transferring a student with ambiguous imported links", () => {
  const district = importedSarah({ ids: true });
  const result = district.apply({ ...date, operations: [
    { kind: "school-transfer", userId: "emma", sourceSchoolId: "lincoln", destinationSchoolId: "washington" }
  ] });
  expect(result).toMatchObject({ valid: false, diagnostics: [expect.objectContaining({ code: "ambiguous_family_role" })] });
});

const identifyGuardian = {
  kind: "set-family-link", studentId: "noah", adultId: "sarah",
  relationship: "legalGuardian", guardian: true, role: "guardian"
} as const;
const removeGuardian = { kind: "remove-family-link", studentId: "noah", adultId: "sarah" } as const;
const transferNoah = {
  kind: "school-transfer", userId: "noah", sourceSchoolId: "lincoln", destinationSchoolId: "washington"
} as const;

it.each([removeGuardian, transferNoah])("rejects $kind while siblings still have ambiguous school responsibilities", operation => {
  const district = importedSarah({ ids: true });
  const result = district.apply({ ...date, operations: [identifyGuardian, operation] });
  expect(result).toMatchObject({ valid: false, diagnostics: [expect.objectContaining({ code: "ambiguous_family_role" })] });
  expect(district.current.revision).toBe(0);
});

it.each([removeGuardian, transferNoah])("ends only the resolved source role on $kind after specifying all siblings", operation => {
  const district = importedSarah({ ids: true });
  const after = unwrap(district.apply({ ...date, operations: [
    ...["emma", "ethan"].map(studentId => ({
      kind: "set-family-link" as const, studentId, adultId: "sarah", relationship: "mother", guardian: true
    })),
    identifyGuardian, operation
  ] }));
  const roles = roundTrip(after.roster).files["roles.csv"]!.rows.filter(row => row.userSourcedId === "sarah");
  expect(roles.find(row => row.orgSourcedId === "lincoln" && row.role === "guardian")?.endDate).toBe(date.effectiveDate);
  expect(roles.filter(row => row.orgSourcedId === "lincoln" && !row.endDate).map(row => row.role).sort()).toEqual(["parent", "teacher"]);
  expect(roles.some(row => row.orgSourcedId === "washington" && row.role === "guardian")).toBe(operation.kind === "school-transfer");
});

it("keeps a new role choice distinct from resolving an existing school assignment", () => {
  const district = importedSarah({ ids: true });
  const after = unwrap(district.apply({ ...date, operations: [
    { ...identifyGuardian, relationship: "aunt", guardian: false, role: "relative" }
  ] }));
  expect(after.roster.files["roles.csv"]!.rows).toContainEqual(expect.objectContaining({
    userSourcedId: "sarah", orgSourcedId: "lincoln", role: "relative", beginDate: date.effectiveDate
  }));
});

it("does not silently drop an unresolved responsibility through student deletion", () => {
  const result = importedSarah({ ids: true }).apply({ ...date, operations: [
    { kind: "delete", file: "users.csv", sourcedId: "noah" }
  ] });
  expect(result).toMatchObject({ valid: false, diagnostics: [expect.objectContaining({ code: "ambiguous_family_role" })] });
});
