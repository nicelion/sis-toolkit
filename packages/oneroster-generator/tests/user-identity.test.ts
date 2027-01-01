import { expect, it } from "vitest";
import { createOneRoster } from "@nicelion/oneroster";
import { createDistrict, generateStudents, importBaseline, openDistrict, type Operation, type Result, type Snapshot } from "../src/index.js";

function unwrap<T>(result: Result<T>) {
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  return result.data;
}
const csv = createOneRoster({ version: "1.2" });
function parsed(snapshot: Snapshot) {
  return unwrap(csv.parse(unwrap(csv.write(snapshot.roster, "zip")))).files;
}
const district = () => unwrap(createDistrict({
  schools: [{ sourcedId: "east" }],
  defaults: { counts: { students: 1, parentsPerStudent: 1, teachers: 1, admins: 0, courses: 1, classes: 1 } }
}));
const userId = "student-1";
const scenario = (...operations: Operation[]) => ({
  effectiveDate: "2025-10-01", modifiedAt: "2025-10-01T12:00:00.000Z", operations
});

it("changes only the requested email or username without regenerating identity", () => {
  const session = district();
  const before = parsed(session.current)["users.csv"]!.rows.find(row => row.sourcedId === userId)!;
  const email = "Preferred@example.org";
  const preview = unwrap(session.preview(scenario({ kind: "change-email", userId, email })));
  expect(preview.changes).toMatchObject([{ file: "users.csv", sourcedId: userId }]);
  const updated = parsed(unwrap(session.commit(preview)));
  expect(updated["users.csv"]!.rows).toContainEqual({ ...before, email });
  const username = "Preferred";
  const renamed = parsed(unwrap(session.apply(scenario({ kind: "change-username", userId, username }))));
  expect(renamed["users.csv"]!.rows).toContainEqual({ ...before, email, username });
});

it("rejects explicit collisions and repeated edits atomically", () => {
  const session = district();
  const parent = session.current.roster.files["users.csv"]!.rows.find(row => row.sourcedId === "parent-1")!;
  const email = { kind: "change-email", userId, email: "new@example.org" } as const;
  for (const [operation, code] of [
    [{ ...email, email: parent.email!.toUpperCase() }, "email_collision"],
    [{ kind: "change-username", userId, username: parent.username }, "username_collision"],
    [{ ...email, email: "invalid" }, "invalid_value"]
  ] as const) expect(session.apply(scenario(operation))).toMatchObject({ valid: false, diagnostics: [{ code }] });
  expect(session.apply(scenario(email, { ...email, email: "other@example.org" }))).toMatchObject({
    valid: false, diagnostics: [{ code: "operation_conflict", operationIndex: 1 }]
  });
  expect(session.current.revision).toBe(0);
});

const replacement = {
  kind: "replace-user-id", userId, newSourcedId: "0007",
  receiverExpectation: "Retire the previous student and link the new student to the same parent."
} as const;

it("previews the replacement, repairs family and assignment links and retains the final old row", () => {
  const session = district();
  const before = parsed(session.current);
  const original = before["users.csv"]!.rows.find(row => row.sourcedId === userId)!;
  const preview = unwrap(session.preview(scenario(replacement)));
  expect(preview.createdIds).toEqual([{ "users.csv": ["0007"] }]);
  expect(preview.summary).toMatchObject({
    "users.csv": { added: 1, removed: 1, updated: 1 },
    "roles.csv": { updated: 1 },
    "enrollments.csv": { updated: 1 }
  });
  expect(unwrap(session.preview(scenario(replacement)))).toEqual(preview);
  const saved = unwrap(session.commit(preview));
  expect(saved.deletions).toMatchObject([{ sourcedId: userId, row: { username: original.username } }]);
  const files = parsed(saved);
  expect(files["users.csv"]!.rows).toContainEqual({ ...original, sourcedId: "0007" });
  expect(files["users.csv"]!.rows.find(row => row.sourcedId === "parent-1")?.agentSourcedIds).toEqual(["0007"]);
  for (const file of ["roles.csv", "enrollments.csv"] as const) {
    const old = before[file]!.rows.find(row => row.userSourcedId === userId)!;
    expect(files[file]!.rows).toContainEqual({ ...old, userSourcedId: "0007" });
  }
});

it("requires receiver expectations and refuses live or retired IDs across retries and arrivals", () => {
  const session = district();
  expect(session.apply(scenario({ ...replacement, receiverExpectation: " " }))).toMatchObject({
    valid: false, diagnostics: [{ path: "operations[0].receiverExpectation" }]
  });
  expect(session.apply(scenario({ ...replacement, newSourcedId: "parent-1" }))).toMatchObject({
    valid: false, diagnostics: [{ path: "operations[0].newSourcedId" }]
  });
  const saved = unwrap(session.apply(scenario(replacement)));
  const resumed = unwrap(openDistrict(JSON.parse(JSON.stringify(saved))));
  expect(resumed.apply(scenario(replacement)).valid).toBe(false);
  expect(resumed.apply(scenario({ ...replacement, userId: "0007", newSourcedId: userId })).valid).toBe(false);
  expect(resumed.apply(scenario(generateStudents({
    school: "east", count: 1, overrides: [{ index: 0, sourcedId: userId }]
  }))).valid).toBe(false);
  const arrival = unwrap(resumed.preview(scenario(generateStudents({ school: "east", count: 1, parentsPerStudent: 0 }))));
  expect(arrival.createdIds[0]?.["users.csv"]).toEqual(["student-2"]);
});

it("rejects unsupported imported references at the replacement step and preserves unrelated metadata", () => {
  const roster = structuredClone(district().current.roster);
  roster.files["demographics.csv"] = { mode: "bulk", rows: [{ sourcedId: userId, "metadata.example": "01" }] };
  const session = unwrap(openDistrict(unwrap(importBaseline(roster, {}))));
  const source = session.current;
  expect(session.apply(scenario(replacement))).toMatchObject({
    valid: false, diagnostics: [{ file: "demographics.csv", code: "missing_reference", operationIndex: 0 }]
  });
  expect(session.current).toBe(source);
  const saved = unwrap(session.apply(scenario({ ...replacement, userId: "parent-1" })));
  expect(saved.roster.files["demographics.csv"]).toEqual(roster.files["demographics.csv"]);
  expect(parsed(saved)["users.csv"]!.rows.find(row => row.sourcedId === userId)?.agentSourcedIds).toEqual(["0007"]);
});

it("keeps same-scenario conflict checks across a user ID replacement", () => {
  const session = district();
  const edit = { kind: "change-email", userId, email: "one@example.org" } as const;
  for (const ops of [
    [replacement, { kind: "departure", users: { ids: [userId] } }],
    [{ kind: "departure", users: { ids: [userId] } }, replacement],
    [replacement, { ...replacement, userId: "0007", newSourcedId: "0008" }],
    [edit, replacement, { ...edit, userId: "0007", email: "two@example.org" }]
  ] as const) {
    expect(session.apply(scenario(...ops))).toMatchObject({ valid: false, diagnostics: [{ code: "operation_conflict" }] });
  }
});

it("exports the old student as deleted and all repaired references as active in one delta", () => {
  const session = district();
  const source = session.current;
  const receiver = createOneRoster({ version: "1.2", receiverSnapshot: source.roster });
  const step = scenario(replacement);
  unwrap(session.apply(step));
  const delta = unwrap(session.deltaSince(source));
  const { files } = unwrap(receiver.parse(unwrap(receiver.write(delta, "zip"))));
  const active = { status: "active", dateLastModified: step.modifiedAt };
  expect(files["users.csv"]!.rows).toHaveLength(3);
  expect(files["users.csv"]!.rows).toEqual(expect.arrayContaining([
    expect.objectContaining({ sourcedId: userId, status: "tobedeleted", dateLastModified: step.modifiedAt }),
    expect.objectContaining({ ...active, sourcedId: "0007", agentSourcedIds: ["parent-1"] }),
    expect.objectContaining({ ...active, sourcedId: "parent-1", agentSourcedIds: ["0007"] })
  ]));
  for (const file of ["roles.csv", "enrollments.csv"] as const)
    expect(files[file]?.rows).toMatchObject([{ ...active, userSourcedId: "0007" }]);
});
