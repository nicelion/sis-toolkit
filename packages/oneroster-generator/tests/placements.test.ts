import { expect, it } from "vitest";
import { createOneRoster } from "@nicelion/oneroster";
import { activeEnrollment, classTerms, classTermEndOn, enrollmentRoles, nextGrades, applyScenario, generateBaseline, type Operation, type Result, type Snapshot } from "../src/index.js";

function unwrap<T>(result: Result<T>) {
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  return result.data;
}

const csv = createOneRoster({ version: "1.2" });
const counts = { students: 1, teachers: 0, admins: 0, parentsPerStudent: 0, classes: 2, courses: 1 };
const source = unwrap(generateBaseline({ schools: ["east", "west"].map(sourcedId => ({ sourcedId, counts })) }));
const userId = "student-1";
const transfer = { kind: "school-transfer", userId, sourceSchoolId: "east", destinationSchoolId: "west" } as const;
function run(snapshot: Snapshot, effectiveDate: string, ...operations: Operation[]) {
  return applyScenario(snapshot, { effectiveDate, modifiedAt: effectiveDate + "T12:00:00.000Z", operations });
}

function roundTrip(snapshot: Snapshot) {
  return unwrap(csv.parse(unwrap(csv.write(snapshot.roster, "zip")))).files;
}

it("moves a student into just the requested class and keeps their identity and source history", () => {
  const moved = unwrap(run(source, "2025-10-01", { ...transfer, destinationClassIds: ["class-2-1"] }));
  const files = roundTrip(moved.snapshot);
  const student = roundTrip(source)["users.csv"]!.rows[0]!;
  expect(files["users.csv"]!.rows.filter(r => r.sourcedId === userId)).toEqual([{ ...student, primaryOrgSourcedId: "west" }]);
  expect(files["roles.csv"]!.rows.filter(r => r.userSourcedId === userId)).toMatchObject([
    { orgSourcedId: "east", endDate: "2025-10-01" },
    { orgSourcedId: "west", beginDate: "2025-10-01", roleType: "primary" }
  ]);
  expect(files["enrollments.csv"]!.rows.filter(r => r.userSourcedId === userId)).toMatchObject([
    { endDate: "2025-10-01" }, { endDate: "2025-10-01" },
    { classSourcedId: "class-2-1", beginDate: "2025-10-01", endDate: "2025-12-20" }
  ]);
});

const back = { ...transfer, sourceSchoolId: "west", destinationSchoolId: "east", destinationClassIds: [] };
it("preserves dates and demotes the historical primary when returning without classes", () => {
  const moved = unwrap(run(source, "2025-10-01", transfer)).snapshot;
  expect(run(moved, "2025-10-01", back)).toMatchObject({ valid: false, diagnostics: [{ code: "empty_assignment" }] });
  const returned = unwrap(run(moved, "2025-10-05", back));
  const files = roundTrip(returned.snapshot);
  expect(files["roles.csv"]!.rows.filter(row => row.userSourcedId === userId)).toMatchObject([
    { roleType: "secondary", endDate: "2025-10-01" },
    { beginDate: "2025-10-01", endDate: "2025-10-05" },
    { roleType: "primary", beginDate: "2025-10-05" }
  ]);
  expect(files["enrollments.csv"]!.rows.filter(row => row.userSourcedId === userId)).toHaveLength(2);
  expect(returned.createdIds[0]?.["roles.csv"]).toEqual(["role-student-1-3"]);
});

const placement = { kind: "class-placement", userId, schoolId: "west", role: "student", classIds: ["class-2-1"] } as const;
it("places an active student at the start of term then changes one enrollment", () => {
  const moved = unwrap(run(source, "2025-07-31", transfer)).snapshot;
  const placed = unwrap(run(moved, "2025-08-01", placement));
  const sourceEnrollmentId = placed.createdIds[0]!["enrollments.csv"]![0]!;
  const change = { kind: "class-enrollment-change", userId, sourceEnrollmentId, destinationClassId: "class-2-2" } as const;
  expect(run(placed.snapshot, "2025-08-01", change)).toMatchObject({ valid: false, diagnostics: [{ code: "empty_assignment" }] });
  const changed = unwrap(run(placed.snapshot, "2025-09-01", change));
  expect(roundTrip(changed.snapshot)["enrollments.csv"]!.rows.slice(-2)).toMatchObject([
    { sourcedId: sourceEnrollmentId, beginDate: "2025-08-01", endDate: "2025-09-01" },
    { classSourcedId: "class-2-2", beginDate: "2025-09-01", endDate: "2025-12-20" }
  ]);
});

it("rejects duplicate, conflicting and out-of-term assignments without changing the source", () => {
  const moved = unwrap(run(source, "2025-09-01", transfer)).snapshot;
  for (const [step, code] of [
    [{ ...placement, role: "teacher" }, "inactive_membership"],
    [{ ...placement, schoolId: "east" }, "inactive_membership"],
    [{ ...placement, classIds: ["class-1-1"] }, "invalid_class"],
    [{ ...placement, classIds: ["class-2-1", "class-2-1"] }, "duplicate_class"]
  ] as const) {
    expect(run(moved, "2025-10-01", step)).toMatchObject({ valid: false, diagnostics: [{ code, operationIndex: 0 }] });
  }
  expect(run(moved, "2025-12-20", placement)).toMatchObject({ valid: false, diagnostics: [{ code: "outside_term" }] });
  expect(run(moved, "2025-10-01", placement, placement)).toMatchObject({ valid: false,
    diagnostics: [{ code: "duplicate_enrollment", operationIndex: 1, path: "operations[1].classIds[0]" }] });
  expect(run(source, "2025-10-01", transfer, back)).toMatchObject({ valid: false,
    diagnostics: [{ code: "operation_conflict", operationIndex: 1 }] });
  expect(run(moved, "2025-10-01", placement).valid).toBe(true);
});

it("offers the same assignment choices to browser forms and dated scenarios", () => {
  const terms = classTerms(source.roster);
  const row = source.roster.files["enrollments.csv"]!.rows[0]!;
  expect(classTermEndOn(row.classSourcedId, "2025-10-01", terms)).toBe("2025-12-20");
  expect(activeEnrollment(row, "2025-12-20", terms)).toBe(false);
  expect(enrollmentRoles.aide).toBe("ext:aide");
  expect(nextGrades(["09"], ["09", "10"])).toEqual(["10"]);
  expect(nextGrades(["10"], ["09", "10"])).toBeUndefined();
});

it("reports a source section change and transfer as competing operations in both orders", () => {
  const moved = unwrap(run(source, "2025-07-31", transfer)).snapshot;
  const placed = unwrap(run(moved, "2025-08-01", placement));
  const sourceEnrollmentId = placed.createdIds[0]!["enrollments.csv"]![0]!;
  const change = { kind: "class-enrollment-change", userId, sourceEnrollmentId, destinationClassId: "class-2-2" } as const;
  for (const operations of [[change, back], [back, change]]) {
    expect(run(placed.snapshot, "2025-09-01", ...operations)).toMatchObject({
      valid: false, diagnostics: [{ code: "operation_conflict", operationIndex: 1 }]
    });
  }
});
