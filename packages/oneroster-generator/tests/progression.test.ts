import { expect, it } from "vitest";
import { createOneRoster } from "@nicelion/oneroster";
import { createDistrict, type Operation, type Result, type Snapshot } from "../src/index.js";

function unwrap<T>(result: Result<T>) {
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  return result.data;
}
const csv = createOneRoster({ version: "1.2" });
function parsed(snapshot: Snapshot) {
  return unwrap(csv.parse(unwrap(csv.write(snapshot.roster, "zip")))).files;
}
const district = () => unwrap(createDistrict({
  schools: [{ sourcedId: "east" }, { sourcedId: "west" }],
  defaults: { counts: { students: 4, teachers: 1, admins: 0, classes: 1, courses: 1, parentsPerStudent: 0 } }
}));
const effectiveDate = "2025-10-01";
const scenario = (...operations: Operation[]) => ({ operations, effectiveDate, modifiedAt: "2025-10-01T12:00:00.000Z" });

it("previews and commits mixed grades without changing assignments", () => {
  const session = district();
  const preview = unwrap(session.preview(scenario({ kind: "advance-grade", users: { ids: ["student-1", "student-3"] } })));
  expect(preview.changes.map(row => row.file)).toEqual(["users.csv", "users.csv"]);
  const files = parsed(unwrap(session.commit(preview)));
  expect(files["users.csv"]!.rows.filter(row => row.sourcedId.startsWith("student-")).slice(0, 4)
    .map(row => row.grades)).toEqual([["10"], ["10"], ["12"], ["12"]]);
});

it("rejects ambiguous grade orders, ineligible users and implicit graduation atomically", () => {
  const session = district();
  const advance = { kind: "advance-grade", users: { ids: ["student-1"] } } as const;
  for (const [operation, code] of [
    [{ ...advance, gradeOrder: ["10", "09"] }, "invalid_grade_order"],
    [{ ...advance, gradeOrder: ["09", "09"] }, "invalid_grade_order"],
    [{ ...advance, gradeOrder: ["08", "10"] }, "unknown_grade"],
    [{ ...advance, users: { ids: ["teacher-1"] } }, "ineligible_user"],
    [{ ...advance, users: { ids: ["student-1", "student-4"] } }, "graduation_required"]
  ] as const) {
    expect(session.apply(scenario(operation))).toMatchObject({ valid: false, diagnostics: [{ code, operationIndex: 0 }] });
  }
  expect(session.current.revision).toBe(0);
});

it("graduates a terminal student and departs sampled staff, retaining dated records and replay IDs", () => {
  const session = district();
  const graduation = { kind: "graduation", users: { ids: ["student-4"] } } as const;
  expect(session.apply(scenario({ kind: "graduation", users: { ids: ["student-1"] } })).valid).toBe(false);
  const preview = unwrap(session.preview(scenario(graduation,
    { kind: "departure", users: { schoolId: "east", role: "teacher", count: 1, seed: 4 } })));
  expect(preview.resolvedOperations[1]).toMatchObject({ users: { resolvedIds: ["teacher-1"] } });
  expect(unwrap(session.preview(scenario(...preview.resolvedOperations))).changes).toEqual(preview.changes);
  const files = parsed(unwrap(session.commit(preview)));
  for (const id of ["student-4", "teacher-1"]) {
    expect(files["users.csv"]!.rows.find(row => row.sourcedId === id)?.enabledUser).toBe(false);
    for (const file of ["roles.csv", "enrollments.csv"] as const)
      expect(files[file]!.rows.filter(row => row.userSourcedId === id)).toMatchObject([{ endDate: effectiveDate }]);
  }
  expect(session.apply(scenario(graduation)).valid).toBe(false);
});

it("rejects competing changes in either order without resampling a different departing student", () => {
  const session = district();
  const departure = { kind: "departure", users: { count: 1, seed: 9, schoolId: "east", grade: "09" } } as const;
  const userId = "student-1";
  for (const other of [
    { kind: "school-transfer", userId, sourceSchoolId: "east", destinationSchoolId: "west" },
    { kind: "advance-grade", users: { ids: [userId] } },
    { kind: "access", userId, enabledUser: "true" }
  ] as const) {
    for (const ops of [[departure, other], [other, departure]]) {
      expect(session.apply(scenario(...ops)).valid).toBe(false);
    }
  }
  expect(session.current.revision).toBe(0);
});

it("samples advancement only from students with a next grade", () => {
  const session = district();
  const users = { schoolId: "east", count: 1, seed: 5 };
  const result = unwrap(session.preview(scenario({ kind: "advance-grade", users })));
  expect(result.changes).toHaveLength(1);
  expect(["student-1", "student-2", "student-3"]).toContain(result.changes[0]!.sourcedId);
  expect(session.preview(scenario({ kind: "advance-grade", users: { ...users, count: 4 } })))
    .toMatchObject({ valid: false, diagnostics: [{ code: "insufficient_candidates" }] });
});

it("rejects removing the selected user or active membership alongside progression in either order", () => {
  const session = district();
  const before = session.current;
  const role = before.roster.files["roles.csv"]!.rows.find(row => row.userSourcedId === "student-1")!;
  for (const removal of [
    { kind: "delete", file: "users.csv", sourcedId: "student-1" },
    { kind: "delete", file: "roles.csv", sourcedId: role.sourcedId }
  ] as const) {
    for (const change of [
      { kind: "departure", users: { ids: ["student-1"] } },
      { kind: "advance-grade", users: { schoolId: "east", grade: "09", count: 1, seed: 1 } }
    ] as const) {
      for (const ops of [[change, removal], [removal, change]]) {
        expect(session.apply(scenario(...ops))).toMatchObject({
          valid: false, diagnostics: expect.arrayContaining([expect.objectContaining({ code: "operation_conflict" })])
        });
        expect(session.current).toBe(before);
      }
    }
  }
});
