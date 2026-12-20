import { expect, it } from "vitest";
import { createOneRoster } from "@nicelion/oneroster";
import { applyScenario, createDistrict, openDistrict, type Result, type Scenario } from "../src/index.js";

function unwrap<T>(result: Result<T>): T {
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  return result.data;
}

const config = { schools: [{ counts: { students: 2, teachers: 1, parentsPerStudent: 0, admins: 0, classes: 1, courses: 1 } }] };
function disable(userId: string) {
  return {
    effectiveDate: "2025-10-02", modifiedAt: "2025-10-02T12:00:00.000Z",
    operations: [{ kind: "access", userId, enabledUser: "false" }]
  } satisfies Scenario;
}

it("previews exact access-only changes without advancing or mutating the branch", () => {
  const district = unwrap(createDistrict(config));
  const source = district.current;
  const before = source.roster.files["users.csv"]!.rows[0]!;
  const step = disable(before.sourcedId);
  const preview = unwrap(applyScenario(source, step));
  expect(unwrap(district.preview(step))).toStrictEqual(preview);
  expect(district.current).toBe(source);
  expect(before.enabledUser).toBe(true);
  expect(preview).toMatchObject({
    sourceRevision: 0, sourceRevisionId: source.revisionId,
    resolvedOperations: step.operations, createdIds: [{}],
    summary: { "users.csv": { added: 0, updated: 1, removed: 0, unchanged: 2 } },
    snapshot: { parentId: source.revisionId, ancestors: [source.revisionId], revision: 1,
      modifications: { "users.csv": { [before.sourcedId]: step.modifiedAt } } }
  });
  expect(preview.changes).toStrictEqual([{
    file: "users.csv", sourcedId: before.sourcedId, before, after: { ...before, enabledUser: false }
  }]);
  for (const file of ["roles.csv", "enrollments.csv"] as const) {
    expect(preview.snapshot.roster.files[file]).toStrictEqual(source.roster.files[file]);
    expect(preview.summary[file]?.unchanged).toBe(source.roster.files[file]!.rows.length);
  }
  expect(Object.isFrozen(preview.snapshot.roster.files["users.csv"]!.rows[0])).toBe(true);
  const csv = createOneRoster({ version: "1.2" });
  const parsed = unwrap(csv.parse(unwrap(csv.write(preview.snapshot.roster, "zip"))));
  expect(parsed.files["users.csv"]!.rows[0]!.enabledUser).toBe(false);
});

it("rejects invalid dates and independent operation conflicts without partial changes", () => {
  const district = unwrap(createDistrict(config));
  const source = district.current;
  const step = disable(source.roster.files["users.csv"]!.rows[0]!.sourcedId);
  const result = district.preview({ ...step, operations: [
    ...step.operations, ...step.operations, ...disable("private-id").operations
  ] });
  expect(result).toMatchObject({ valid: false, diagnostics: [
    { operationIndex: 1, code: "operation_conflict" }, { operationIndex: 2, code: "unknown_user" }
  ] });
  expect(JSON.stringify(result)).not.toContain("private-id");
  expect(district.current).toBe(source);
  for (const invalid of [
    { effectiveDate: "2025-02-29" }, { modifiedAt: "2025-10-02T12:00:00.000+01:00" },
    { modifiedAt: "2025-02-29T12:00:00.000Z" }, { operations: [] },
    { operations: [{ kind: "access", enabledUser: "yes" }] },
    { operations: [{ kind: "unknown" }] }, { operations: [null] }
  ]) expect(district.preview({ ...step, ...invalid } as Scenario)).toMatchObject({ valid: false });
  const next = unwrap(district.preview(step)).snapshot;
  for (const invalid of [
    { effectiveDate: "2025-10-01" }, { modifiedAt: "2025-10-02T11:59:59.999Z" }
  ]) expect(applyScenario(next, { ...disable(source.roster.files["users.csv"]!.rows[1]!.sourcedId), ...invalid }))
    .toMatchObject({ valid: false });
});

it("rechecks saved proposals against the exact branch and preserves row modification times", () => {
  const left = unwrap(createDistrict(config));
  const source = left.current;
  const right = unwrap(openDistrict(source));
  const [first, second, third] = source.roster.files["users.csv"]!.rows.map(user => disable(user.sourcedId));
  const proposal = unwrap(left.preview(first!));
  for (const altered of [
    { ...proposal, changes: [] }, { ...proposal, scenario: second! },
    { ...proposal, snapshot: { ...proposal.snapshot, reservations: {} } }
  ]) {
    expect(left.commit(altered)).toMatchObject({ valid: false, diagnostics: [{ code: "altered_preview" }] });
    expect(left.current).toBe(source);
  }
  const child = unwrap(left.commit(JSON.parse(JSON.stringify(proposal))));
  expect(child).toStrictEqual(proposal.snapshot);
  expect(left.current).toBe(child);
  expect(unwrap(right.apply(second!)).revision).toBe(child.revision);
  expect(right.current.revisionId).not.toBe(child.revisionId);
  const step = { ...third!, modifiedAt: "2025-10-03T10:00:00.000Z" };
  const later = unwrap(left.preview(step));
  expect(right.commit(later)).toMatchObject({ valid: false, diagnostics: [{ code: "stale_preview" }] });
  expect(left.apply({ ...step, operations: [...step.operations, ...first!.operations] })).toMatchObject({ valid: false });
  expect(left.current).toBe(child);
  expect(unwrap(left.apply(step))).toStrictEqual(later.snapshot);
  expect(unwrap(openDistrict(left.current)).current.modifications?.["users.csv"]).toEqual({
    [first!.operations[0]!.userId]: first!.modifiedAt, [third!.operations[0]!.userId]: step.modifiedAt
  });
});
