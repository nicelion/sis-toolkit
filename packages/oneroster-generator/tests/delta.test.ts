import { createOneRoster } from "@nicelion/oneroster";
import { expect, it } from "vitest";
import { generateParents, importBaseline, generateBaseline, generateDelta, openDistrict, restoreRevision, type Operation, type Result, type Snapshot } from "../src/index.js";

function unwrap<T>(result: Result<T>): T {
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  return result.data;
}

const counts = { students: 1, teachers: 0, admins: 0, parentsPerStudent: 0, classes: 1, courses: 1 };
const source = unwrap(generateBaseline({ schools: ["east", "west"].map(sourcedId => ({ sourcedId, counts })) }));
const userId = "student-1";
const disable = { kind: "access", userId, enabledUser: "false" } as const;
function step(day: number, ...operations: Operation[]) {
  const effectiveDate = "2025-10-0" + day;
  return { effectiveDate, modifiedAt: effectiveDate + "T12:00:00.000Z", operations };
}

it("exports net changes from an earlier saved snapshot using each row's last change", () => {
  const district = unwrap(openDistrict(source));
  unwrap(district.apply(step(1, { kind: "school-transfer", userId, sourceSchoolId: "east",
    destinationSchoolId: "west", destinationClassIds: ["class-2-1"] })));
  const target = unwrap(district.apply(step(2, disable)));
  const delta = unwrap(district.deltaSince(source));
  expect(delta.files["users.csv"]).toMatchObject({ mode: "delta", rows: [
    { sourcedId: userId, status: "active", dateLastModified: step(2).modifiedAt, enabledUser: false }
  ] });
  for (const file of ["roles.csv", "enrollments.csv"] as const) {
    expect(delta.files[file]?.rows).toMatchObject([
      { status: "active", endDate: "2025-10-01", dateLastModified: step(1).modifiedAt },
      { status: "active", beginDate: "2025-10-01", dateLastModified: step(1).modifiedAt }
    ]);
  }
  verifyExchange(source, target);
  expect(unwrap(generateDelta(source, JSON.parse(JSON.stringify(target))))).toEqual(delta);
});

function verifyExchange(previous: Snapshot, current: Snapshot) {
  const receiver = createOneRoster({ version: "1.2", receiverSnapshot: previous.roster });
  const delta = unwrap(generateDelta(previous, current));
  for (const written of [receiver.write(delta), receiver.write(delta, "zip")]) {
    if (!written.valid) throw Error(JSON.stringify(written.diagnostics));
    expect(written.diagnostics).toEqual([]);
    const parsed = unwrap(receiver.parse(written.data));
    const result = structuredClone(previous.roster);
    for (const [file, part] of Object.entries(parsed.files)) {
      const key = file as keyof typeof result.files;
      const rows = new Map(result.files[key]?.rows.map(row => [row.sourcedId, row]));
      for (const { status, dateLastModified, ...row } of part.rows) {
        expect(dateLastModified).toBeTruthy();
        if (status === "tobedeleted") expect(rows.delete(row.sourcedId)).toBe(true);
        else rows.set(row.sourcedId, row);
      }
      if (rows.size) Object.assign(result.files, { [key]: { mode: "bulk", rows: [...rows.values()] } });
      else delete result.files[key];
    }
    expect(result.files).toEqual(current.roster.files);
  }
  return delta;
}

it("sends the final removed row and its cascades but skips additions removed within the interval", () => {
  const district = unwrap(openDistrict(source));
  const moved = unwrap(district.apply(step(1, { kind: "school-transfer", userId, sourceSchoolId: "east",
    destinationSchoolId: "west", destinationClassIds: ["class-2-1"] })));
  const target = unwrap(district.apply(step(2, { kind: "delete", file: "users.csv", sourcedId: userId })));
  const delta = verifyExchange(source, target);
  expect(delta.files["users.csv"]?.rows).toMatchObject([
    { sourcedId: userId, primaryOrgSourcedId: "west", status: "tobedeleted", dateLastModified: step(2).modifiedAt }
  ]);
  expect(delta.files["roles.csv"]?.rows).toHaveLength(1);
  expect(delta.files["enrollments.csv"]?.rows).toHaveLength(1);
  expect(verifyExchange(moved, target).files["roles.csv"]?.rows).toHaveLength(2);
});

it("rejects siblings, reversed intervals, damaged history and unrecorded removals", () => {
  const left = unwrap(openDistrict(source));
  const right = unwrap(openDistrict(source));
  const changed = unwrap(left.apply(step(1, disable)));
  const removed = unwrap(right.apply(step(1, { kind: "delete", file: "users.csv", sourcedId: userId })));
  const missing = unwrap(restoreRevision(removed.roster, source.config, { previous: source, ...step(1) }));
  expect(generateDelta(source, missing)).toMatchObject({ valid: false, diagnostics: [{ code: "missing_history" }] });
  expect(generateDelta(source, { ...changed, modifications: {} })).toMatchObject({ valid: false });
  for (const previous of [changed, removed]) {
    expect(generateDelta(previous, source)).toMatchObject({ valid: false, diagnostics: [{ code: "unrelated_revisions" }] });
  }
  expect(generateDelta(changed, removed)).toMatchObject({ valid: false, diagnostics: [{ code: "unrelated_revisions" }] });
});

it("writes only a manifest for identical snapshots, reverts and settings changes", () => {
  const district = unwrap(openDistrict(source));
  unwrap(district.apply(step(1, disable)));
  const reverted = unwrap(district.apply(step(2, { ...disable, enabledUser: "true" })));
  const settings = unwrap(district.apply(step(3, { kind: "settings", settings: { defaults: { domain: "new.test" } } })));
  for (const previous of [source, reverted, settings]) expect(verifyExchange(previous, settings).files).toEqual({});
});

it("exports only the manifest after reverting an imported student's first parent link", () => {
  const roster = structuredClone(source.roster);
  delete roster.files["users.csv"]!.rows[0]!.agentSourcedIds;
  const start = unwrap(importBaseline(roster, {}));
  const session = unwrap(openDistrict(start));
  const linked = unwrap(session.apply(step(1, generateParents({ school: "east", count: 1, studentIds: [userId] }))));
  const parent = linked.roster.files["users.csv"]!.rows[0]!.agentSourcedIds![0]!;
  expect(unwrap(session.deltaSince(start)).files["users.csv"]?.rows).toHaveLength(2);
  unwrap(session.apply(step(2, { kind: "delete", file: "users.csv", sourcedId: parent })));
  expect(unwrap(session.deltaSince(start)).files).toEqual({});
});
