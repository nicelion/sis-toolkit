import { createOneRoster, type AuthoredFileSet, type CsvResult } from "@nicelion/oneroster";
import { expect, it } from "vitest";
import { createInvalidExport } from "../src/index.js";

const binding = createOneRoster({ version: "1.2" });
const district = { sourcedId: "001", name: 'Lake, "North"\nDistrict', type: "district" } as const;
const bulk: AuthoredFileSet = {
  files: { "orgs.csv": { mode: "bulk", rows: [district] } }
};

function checked<T>(result: CsvResult<T>) {
  if (!result.valid) throw new Error(JSON.stringify(result.diagnostics));
  return result.data;
}

it("duplicates a named row in a separate CSV fixture while ordinary writing remains strict", () => {
  const original = checked(binding.write(bulk));
  const saved = structuredClone(original);
  const violations = [{ kind: "duplicateId", file: "orgs.csv", sourcedId: "001" }] as const;
  const fixture = createInvalidExport(original, violations);
  expect(fixture.valid).toBe(true);
  if (!fixture.valid) return;
  const { artifact, expected, observed, matched } = fixture.data;
  expect(fixture.data.violations).toEqual(violations);
  expect(matched).toBe(true);
  expect(expected).toEqual([
    { severity: "error", code: "duplicate_id", file: "orgs.csv", record: 3, field: "sourcedId" }
  ]);
  expect(Array.isArray(artifact)).toBe(true);
  expect(binding.parse(artifact)).toMatchObject({ valid: false, diagnostics: expected });
  expect(observed).toEqual(binding.parse(artifact).diagnostics);
  expect(original).toEqual(saved);
  expect(binding.parse(original).valid).toBe(true);
  expect(binding.write({ files: { "orgs.csv": { mode: "bulk", rows: [district, district] } } }).valid).toBe(false);
});

const roles: AuthoredFileSet = {
  files: {
    "roles.csv": { mode: "delta", rows: [{
      status: "active", dateLastModified: "2026-01-01T00:00:00.000Z",
      sourcedId: "r1", userSourcedId: "u1", orgSourcedId: "001", role: "student", roleType: "primary"
    }] }
  }
};

it("retains a repeatable ZIP with the targeted missing field, invalid date and invalid role", () => {
  const original = checked(binding.write(roles, "zip"));
  const saved = original.slice();
  const target = { file: "roles.csv", sourcedId: "r1" } as const;
  const result = createInvalidExport(original, [
    { ...target, kind: "missingRequiredField", field: "roleType" },
    { ...target, kind: "invalidDate", field: "beginDate" },
    { ...target, kind: "invalidRole" }
  ]);
  expect(result.valid).toBe(true);
  if (!result.valid) return;
  expect(result.data.matched).toBe(true);
  expect(result.data.artifact).toBeInstanceOf(Uint8Array);
  const retained = structuredClone(result.data.artifact);
  for (const zip of [result.data.artifact, retained]) {
    expect(binding.parse(zip)).toMatchObject({
      valid: false,
      diagnostics: ["roleType", "role", "beginDate"].map(field => ({
        code: "invalid_field", file: "roles.csv", record: 2, field
      }))
    });
  }
  expect(original).toEqual(saved);
  expect(binding.parse(original).valid).toBe(true);
});

const receiverSnapshot = {
  files: { "users.csv": { rows: [{ sourcedId: "u1" }] }, "orgs.csv": { rows: [district] } }
};

it("distinguishes an external delta reference from a target missing at the receiver", () => {
  const original = checked(binding.write(roles));
  const violation = { kind: "missingReference", file: "roles.csv", sourcedId: "r1", field: "userSourcedId" } as const;
  const receiver = createOneRoster({ version: "1.2", receiverSnapshot });
  expect(receiver.parse(original).valid).toBe(true);
  const result = createInvalidExport(original, [violation], { receiverSnapshot });
  const location = { file: "roles.csv", field: "userSourcedId", record: 2 };
  expect(result).toMatchObject({ valid: true, data: {
    matched: true, referenceCheck: "receiver",
    expected: [{ ...location, severity: "error", code: "missing_reference" }]
  } });
  if (!result.valid) return;
  expect(receiver.parse(result.data.artifact)).toMatchObject({ valid: false, diagnostics: result.data.expected });
  expect(binding.parse(result.data.artifact)).toMatchObject({
    valid: true, diagnostics: expect.arrayContaining([
      expect.objectContaining({ ...location, severity: "warning", code: "unresolved_reference" })
    ])
  });
  expect(createInvalidExport(original, [violation], { receiverSnapshot: { files: {} } })).toMatchObject({
    valid: false, diagnostics: expect.arrayContaining([expect.objectContaining({ code: "invalid_fixture_source" })])
  });
});

it("rejects missing, conflicting and ineffective targets without exposing partial artifacts", () => {
  const original = checked(binding.write(bulk));
  const target = { file: "orgs.csv", sourcedId: "001" } as const;
  const clear = { ...target, kind: "missingRequiredField", field: "name" } as const;
  for (const violations of [
    [],
    [{ ...clear, sourcedId: "absent" }],
    [{ ...clear, field: "unknown" }],
    [clear, clear],
    [{ ...clear, field: "identifier" }],
    [{ ...target, kind: "invalidRole" }]
  ] as const) {
    const result = createInvalidExport(original, violations);
    expect(result).toMatchObject({
      valid: false,
      diagnostics: expect.arrayContaining([expect.objectContaining({ code: "fixture_setup_failed" })])
    });
    expect(result).not.toHaveProperty("data");
  }
  expect(binding.parse(original).valid).toBe(true);
});

it("reports a mismatch if another requested mutation masks a reference error on the same row", () => {
  const target = { file: "roles.csv", sourcedId: "r1" } as const;
  const result = createInvalidExport(checked(binding.write(roles)), [
    { ...target, kind: "missingReference", field: "userSourcedId" },
    { ...target, kind: "invalidRole" }
  ], { receiverSnapshot });
  expect(result).toMatchObject({
    valid: false, matched: false, expected: [{ code: "missing_reference" }, { code: "invalid_field" }],
    observed: [{ code: "invalid_field" }],
    diagnostics: [expect.objectContaining({ code: "fixture_setup_failed", path: "violations[0]" })]
  });
});

it("matches only newly introduced standalone delta warnings and treats bulk misses as errors", () => {
  const school = { sourcedId: "002", name: "East", type: "school", parentSourcedId: "001" } as const;
  const request = {
    kind: "missingReference", file: "orgs.csv", sourcedId: "002", field: "parentSourcedId"
  } as const;
  const complete = checked(binding.write({ files: { "orgs.csv": { mode: "bulk", rows: [district, school] } } }));
  expect(createInvalidExport(complete, [request])).toMatchObject({
    valid: true, data: { observed: [{ code: "missing_reference", severity: "error", record: 3 }] }
  });
  const stamp = { status: "active", dateLastModified: "2026-01-01T00:00:00.000Z" } as const;
  const delta = checked(binding.write({
    files: { "orgs.csv": { mode: "delta", rows: [{ ...district, ...stamp }, { ...school, ...stamp }] } }
  }));
  expect(createInvalidExport(delta, [request])).toMatchObject({
    valid: true, data: { observed: [{ code: "unresolved_reference", severity: "warning", record: 3 }] }
  });
  const partial = checked(binding.write({ files: { "orgs.csv": { mode: "delta", rows: [{ ...school, ...stamp }] } } }));
  expect(createInvalidExport(partial, [request])).toMatchObject({ valid: false, matched: false });
});

it("rejects an unknown violation instead of clearing the named field", () => {
  const unknown = { kind: "invalidName", file: "orgs.csv", sourcedId: "001", field: "name" };
  expect(createInvalidExport(checked(binding.write(bulk)), [JSON.parse(JSON.stringify(unknown))])).toMatchObject({
    valid: false, diagnostics: [{ code: "fixture_setup_failed", path: "violations[0]" }]
  });
});
