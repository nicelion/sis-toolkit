import { expect, it } from "vitest";
import { createOneRoster, type AuthoredFileSet } from "@nicelion/oneroster";
import { generateFileSet, importBaseline, openDistrict, type Result } from "../src/index.js";

function unwrap<T>(result: Result<T>) {
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  return result.data;
}

const csv = createOneRoster({ version: "1.2" });
function source(): AuthoredFileSet {
  const roster = unwrap(generateFileSet({
    district: { name: "District", sourcedId: "001" },
    systemName: "Publisher", systemCode: "007",
    schools: [{ name: "East", sourcedId: "002", counts: {
      students: 1, parentsPerStudent: 0, admins: 0, teachers: 0, courses: 1, classes: 1
    } }]
  }));
  const student = roster.files["users.csv"]!.rows[0]!;
  student["metadata.vendor"] = "00,4";
  roster.files["demographics.csv"] = {
    mode: "bulk", rows: [{ sourcedId: student.sourcedId, birthDate: "2010-02-03", "metadata.note": "a,b" }]
  };
  return roster;
}

it("imports authored and parsed bulk records, then reopens and exports all supported data", () => {
  const authored = source();
  const parsed = unwrap(csv.parse(unwrap(csv.write(authored, "zip")), { includeCsv: true }));
  for (const input of [authored, parsed]) {
    const result = importBaseline(input, { seed: 17, schools: { "002": { domain: "future.test" } } });
    expect(result.diagnostics).toMatchObject([{ code: "incomplete_id_history", severity: "warning" }]);
    const saved = JSON.parse(JSON.stringify(unwrap(result)));
    const { current } = unwrap(openDistrict(saved));
    expect(current).toMatchObject({
      revision: 0, incompleteIdHistory: true,
      settings: { seed: 17, district: { sourcedId: "001" }, schools: [{ sourcedId: "002", name: "East", domain: "future.test" }] }
    });
    expect(current.roster.manifest).toEqual(authored.manifest);
    expect(current.roster).not.toHaveProperty("csv");
    expect(unwrap(csv.parse(unwrap(csv.write(current.roster, "zip"))))).toEqual({
      files: parsed.files, manifest: parsed.manifest
    });
  }
});

it("rejects non-bulk, ambiguous, disconnected and incomplete rosters without producing a snapshot", () => {
  const disconnected = source();
  delete disconnected.files["orgs.csv"]!.rows[1]!.parentSourcedId;
  const incomplete = source();
  delete incomplete.files["roles.csv"];
  const mixed = source();
  mixed.files["demographics.csv"] = { mode: "delta", rows: [{
    sourcedId: "student-1", status: "active", dateLastModified: "2025-10-01T12:00:00.000Z"
  }] };
  const delta = unwrap(generateFileSet({ schoolCount: 0 }, { mode: "delta" }));
  const multiple = unwrap(generateFileSet({ districts: [{ schoolCount: 0 }, { schoolCount: 0 }] }));
  for (const [input, code] of [
    [{ files: {} }, "district_scope"], [disconnected, "district_scope"], [multiple, "district_scope"],
    [delta, "bulk_required"], [mixed, "bulk_required"], [incomplete, "missing_role"]
  ] as const) {
    const result = importBaseline(input, {});
    expect(result.valid).toBe(false);
    expect(result.diagnostics).toContainEqual(expect.objectContaining({ severity: "error", code }));
    expect(result).not.toHaveProperty("data");
  }
});

it("combines historical reservations with live IDs for future allocations", () => {
  const roster = source();
  const settings = { idFormats: { student: { kind: "sequence", prefix: "student-" } } } as const;
  const result = importBaseline(roster, settings, { "users.csv": ["student-1", "student-2"] });
  expect(result.diagnostics).toEqual([]);
  const district = unwrap(openDistrict(JSON.parse(JSON.stringify(unwrap(result)))));
  expect(district.current.reservations["users.csv"]).toEqual(["student-1", "student-2"]);
  expect(unwrap(district.previewUserId("student", "002"))).toBe("student-3");
  expect(importBaseline(roster, settings, { "users.csv": [""] })).toMatchObject({ valid: false });
});

it("requires explicit settings keyed to actual schools", () => {
  const roster = source();
  expect(importBaseline(roster, JSON.parse("null"))).toMatchObject({ valid: false });
  expect(importBaseline(roster, { schools: { "001": {} } })).toMatchObject({
    valid: false, diagnostics: [{ code: "unknown_school", path: "settings.schools.001" }]
  });
});
