import { expect, it } from "vitest";
import { createOneRoster } from "@nicelion/oneroster";
import { createDistrict, generateBulkOmission, generateDelta, type Result } from "../src/index.js";

function unwrap<T>(result: Result<T>): T {
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  return result.data;
}

const config = { schools: [{ counts: {
  students: 2, teachers: 1, parentsPerStudent: 1, admins: 0, classes: 1, courses: 1
} }] };

it("omits a student only from the test ZIP and leaves the next delta and history intact", () => {
  const district = unwrap(createDistrict(config));
  const baseline = district.current;
  const source = unwrap(district.apply({
    effectiveDate: "2025-10-02", modifiedAt: "2025-10-02T12:00:00.000Z",
    operations: [{ kind: "delete", file: "users.csv", sourcedId: "student-2" }]
  }));
  const saved = structuredClone(source);
  const delta = unwrap(generateDelta(baseline, source));
  const test = unwrap(generateBulkOmission(source, "student-1"));
  expect(test.summary).toMatchObject({
    "users.csv": { removed: 1, updated: 1 }, "roles.csv": { removed: 1 }, "enrollments.csv": { removed: 1 }
  });
  expect(test.changes.find(change => change.sourcedId === "parent-1")).toMatchObject({
    before: { agentSourcedIds: ["student-1"] }, after: { agentSourcedIds: [] }
  });
  const csv = createOneRoster({ version: "1.2" });
  const { files } = unwrap(csv.parse(unwrap(csv.write(test.roster, "zip"))));
  expect(files["users.csv"]!.rows.map(row => row.sourcedId)).not.toContain("student-1");
  expect(files["users.csv"]!.rows.find(row => row.sourcedId === "parent-1")!.agentSourcedIds).toEqual([]);
  for (const file of ["roles.csv", "enrollments.csv"] as const) {
    expect(files[file]!.rows.map(row => row.userSourcedId)).not.toContain("student-1");
  }
  expect(district.current).toEqual(saved);
  expect(unwrap(generateDelta(baseline, source))).toEqual(delta);
});

it("identifies an absent user without returning an export", () => {
  const { current } = unwrap(createDistrict(config));
  const result = generateBulkOmission(current, "missing");
  expect(result).toMatchObject({ valid: false, diagnostics: [{ code: "unknown_record", path: "userId" }] });
  expect(result).not.toHaveProperty("data");
});
