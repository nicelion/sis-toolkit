import { expect, it } from "vitest";
import { createOneRoster } from "@nicelion/oneroster";
import { applyScenario, generateBaseline, type Result, type Operation } from "../src/index.js";

function unwrap<T>(result: Result<T>) {
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  return result.data;
}

const csv = createOneRoster({ version: "1.2" });
const counts = { students: 0, teachers: 1, admins: 0, classes: 2, courses: 1 };
const source = unwrap(generateBaseline({ schools: [{ sourcedId: "east", counts }] }));
const before = unwrap(csv.parse(unwrap(csv.write(source.roster, "zip")))).files;
const [ending, continuing] = before["enrollments.csv"]!.rows;
const role = before["roles.csv"]!.rows[0]!;
const change = {
  kind: "staff-role-change", userId: role.userSourcedId, sourceRoleId: role.sourcedId,
  replacementRole: "principal", teachingAssignments: [
    { enrollmentId: ending!.sourcedId, action: "end" },
    { enrollmentId: continuing!.sourcedId, action: "continue" }
  ]
} as const;
const dates = { effectiveDate: "2025-10-01", modifiedAt: "2025-10-01T15:00:00.000Z" };
function run(...operations: Operation[]) {
  return applyScenario(source, { ...dates, operations });
}

it("retains identity and one teaching assignment when a teacher becomes principal", () => {
  const preview = unwrap(run(change));
  const files = unwrap(csv.parse(unwrap(csv.write(preview.snapshot.roster, "zip")))).files;
  expect(files["users.csv"]).toEqual(before["users.csv"]);
  expect(files["roles.csv"]!.rows).toEqual([
    { ...role, roleType: "secondary", endDate: dates.effectiveDate },
    { ...role, sourcedId: preview.createdIds[0]!["roles.csv"]![0], role: "principal", beginDate: dates.effectiveDate }
  ]);
  expect(files["enrollments.csv"]!.rows).toEqual([{ ...ending, endDate: dates.effectiveDate }, continuing]);
});

it("requires exactly one decision per active assignment and a different eligible staff role", () => {
  const saved = structuredClone(source);
  for (const [patch, code] of [
    [{ replacementRole: "teacher" }, "invalid_staff_role"],
    [{ replacementRole: "student" }, "invalid_staff_role"],
    [{ teachingAssignments: [] }, "invalid_teaching_assignments"],
    [{ teachingAssignments: [change.teachingAssignments[0], change.teachingAssignments[0]] }, "invalid_teaching_assignments"],
    [{ userId: "someone-else" }, "inactive_membership"]
  ] as const) {
    expect(run({ ...change, ...patch } as Operation)).toMatchObject({ valid: false, diagnostics: [{ code, operationIndex: 0 }] });
  }
  expect(source).toEqual(saved);
});

it("rejects repeated changes and preserves role history at an exclusive end date", () => {
  expect(run(change, change)).toMatchObject({ valid: false, diagnostics: [{ code: "operation_conflict", operationIndex: 1 }] });
  const first = unwrap(run(change));
  expect(applyScenario(first.snapshot, { ...dates, operations: [change] })).toMatchObject({
    valid: false, diagnostics: [{ code: "inactive_membership" }]
  });
  const returnToTeaching = {
    ...change, replacementRole: "teacher", sourceRoleId: first.createdIds[0]!["roles.csv"]![0]!,
    teachingAssignments: [change.teachingAssignments[1]]
  } as const;
  expect(applyScenario(first.snapshot, { ...dates, operations: [returnToTeaching] })).toMatchObject({
    valid: false, diagnostics: [{ code: "empty_assignment" }]
  });
  const next = unwrap(applyScenario(first.snapshot, {
    effectiveDate: "2025-11-01", modifiedAt: "2025-11-01T00:00:00.000Z", operations: [returnToTeaching]
  }));
  expect(next.snapshot.roster.files["roles.csv"]!.rows).toMatchObject([
    { role: "teacher", roleType: "secondary", endDate: dates.effectiveDate },
    { role: "principal", roleType: "secondary", endDate: "2025-11-01" },
    { role: "teacher", roleType: "primary", beginDate: "2025-11-01" }
  ]);
});

it("rejects departure and teaching decisions in either order", () => {
  const departure = { kind: "departure", users: { role: "teacher", count: 1, seed: 22 } } as const;
  for (const operations of [[departure, change], [change, departure]]) {
    expect(run(...operations)).toMatchObject({ valid: false,
      diagnostics: [{ code: "operation_conflict", operationIndex: 1 }] });
  }
});
