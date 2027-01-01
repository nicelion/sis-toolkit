import { expect, it } from "vitest";
import { createOneRoster } from "@nicelion/oneroster";
import { createDistrict, selectUsers, type Result, type UserSelection } from "../src/index.js";

function unwrap<T>(result: Result<T>): T {
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  return result.data;
}

const config = {
  schools: [{ sourcedId: "east" }, { sourcedId: "west" }],
  defaults: { grades: ["09", "10"], counts: { students: 8, parentsPerStudent: 0, teachers: 1, admins: 0 } }
};
const date = "2025-10-02";
const criteria = { schoolId: "east", role: "student", grade: "09", count: 2, seed: 7 };

it("samples active memberships without replacement independent of user and role order", () => {
  const roster = structuredClone(unwrap(createDistrict(config)).current.roster);
  const roles = roster.files["roles.csv"]!.rows;
  roles[0]!.endDate = date;
  roles[2]!.beginDate = "2025-10-03";
  roles[4]!.beginDate = date;
  const selection = unwrap(selectUsers(roster, criteria, date));
  expect([...selection.resolvedIds].sort()).toEqual(["student-5", "student-7"]);
  roster.files["users.csv"]!.rows = [...roster.files["users.csv"]!.rows].reverse();
  roster.files["roles.csv"]!.rows = [...roles].reverse();
  expect(unwrap(selectUsers(roster, criteria, date))).toEqual(selection);
});

it("checks explicit organization eligibility and reports invalid selections without leaking IDs", () => {
  const roster = unwrap(createDistrict(config)).current.roster;
  const ids = ["student-3", "student-1"];
  const explicit = { orgId: "east", ids };
  expect(unwrap(selectUsers(roster, explicit, date)).resolvedIds).toEqual(ids);
  for (const [selection, code, path] of [
    [{ ...explicit, ids: ["student-1", "student-9"] }, "ineligible_user", "ids[1]"],
    [{ ids: ["student-1", "student-1"] }, "duplicate_user", "ids[1]"],
    [{ ids: ["missing-private-id"] }, "ineligible_user", "ids[0]"],
    [{ ...criteria, count: 5 }, "insufficient_candidates", "count"],
    [{ ...criteria, count: 0 }, "invalid_selection", "count"],
    [{ ...criteria, ids }, "invalid_selection", "count"],
    [{ ...criteria, schoolId: roster.files["orgs.csv"]!.rows[0]!.sourcedId }, "unknown_school", "schoolId"],
    [{ ...criteria, resolvedIds: ["student-9"] }, "selection_mismatch", "resolvedIds"]
  ] as const) {
    const result = selectUsers(roster, selection, date);
    expect(result).toMatchObject({ valid: false, diagnostics: [{ code, path }] });
    expect(JSON.stringify(result)).not.toContain("missing-private-id");
  }
});

function disable(users: UserSelection) {
  return { kind: "access", users, enabledUser: "false" } as const;
}

const step = { effectiveDate: date, modifiedAt: date + "T12:00:00.000Z" };

it("reviews and replays the exact sampled access change after reordering the input rows", () => {
  const district = unwrap(createDistrict(config));
  const preview = unwrap(district.preview({ ...step, operations: [disable(criteria)] }));
  const operations = JSON.parse(JSON.stringify(preview.resolvedOperations));
  expect(operations).toEqual([disable({ ...criteria, resolvedIds: ["student-7", "student-5"] })]);
  expect(preview.summary["users.csv"]?.updated).toBe(2);
  expect(unwrap(district.commit(preview))).toEqual(preview.snapshot);
  const reordered = unwrap(createDistrict({
    ...config,
    schools: [{ sourcedId: "east", overrides: { students: Array.from({ length: 8 }, (_, index) =>
      ({ index, sourcedId: "student-" + (index < 7 ? 7 - index : 8) })) } }, { sourcedId: "west" }]
  }));
  const replay = unwrap(reordered.apply({ ...step, operations }));
  const csv = createOneRoster({ version: "1.2" });
  const parsed = unwrap(csv.parse(unwrap(csv.write(replay.roster, "zip"))));
  expect(parsed.files["users.csv"]!.rows.filter(row => !row.enabledUser).map(row => row.sourcedId))
    .toEqual(["student-7", "student-5"]);
});

it("rejects overlapping groups and failed replay atomically", () => {
  const district = unwrap(createDistrict(config));
  const source = district.current;
  for (const [users, code, path] of [
    [{ ids: ["student-3", "student-1"] }, "operation_conflict", "users.ids[1]"],
    [{ ...criteria, resolvedIds: ["student-9"] }, "selection_mismatch", "users.resolvedIds"],
    [{ ...criteria, count: 4 }, "insufficient_candidates", "users.count"]
  ] as const) {
    expect(district.apply({ ...step, operations: [disable({ ids: ["student-1"] }), disable(users)] }))
      .toMatchObject({ valid: false, diagnostics: [{ operationIndex: 1, code, path: "operations[1]." + path }] });
    expect(district.current).toBe(source);
  }
});
