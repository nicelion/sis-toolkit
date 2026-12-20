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
        studentId, adultId: family.adultIds[0], ...(metadata.relationships ? { relationship: "parent" } : {})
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
