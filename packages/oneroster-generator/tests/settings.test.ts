import { expect, it } from "vitest";
import { createOneRoster } from "@nicelion/oneroster";
import { createDistrict, createRecords, generateStudents, openDistrict, type Snapshot, type DistrictConfig, type Result } from "../src/index.js";

function unwrap<T>(result: Result<T>): T {
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  return result.data;
}

const config: DistrictConfig = {
  defaults: {
    counts: { students: 1, teachers: 0, admins: 0, parentsPerStudent: 0, courses: 1, classes: 1 },
    domain: "old.test", emails: { student: "{sourcedId}@{domain}" }
  },
  schools: [{ name: "East", sourcedId: "002" }, { name: "West", sourcedId: "001" }]
};
const when = { effectiveDate: "2025-11-01", modifiedAt: "2025-11-01T00:00:00.000Z" };

it("versions generation defaults and overrides by saved school ID without touching rows or reservations", () => {
  const district = unwrap(createDistrict(config));
  const before = district.current;
  const preview = unwrap(district.preview({ ...when, operations: [{
    kind: "settings", settings: { defaults: { domain: "new.test" }, schools: { "001": { domain: "west.test" } } }
  }] }));
  expect(preview.changes).toEqual([]);
  const after = unwrap(district.commit(preview));
  expect(after).toMatchObject({ revision: 1, parentId: before.revisionId, ...when });
  expect(after.roster).toStrictEqual(before.roster);
  expect(after.reservations).toStrictEqual(before.reservations);
  const reopen = (value: unknown) => unwrap(openDistrict(JSON.parse(JSON.stringify(value)))).current;
  expect(reopen(after).settings.schools).toMatchObject([
    { sourcedId: "002", domain: "new.test" }, { sourcedId: "001", domain: "west.test" }
  ]);
  expect(reopen(before).settings.schools.map(school => school.domain)).toEqual(["old.test", "old.test"]);
});

it("applies new conventions only to subsequent arrivals on the edited branch", () => {
  const district = unwrap(createDistrict(config));
  const sibling = unwrap(openDistrict(district.current));
  const after = unwrap(district.apply({ ...when, operations: [{
    kind: "settings", settings: {
      district: { abbreviation: "North" },
      idFormats: { student: { kind: "sequence", prefix: "p", padding: 3 } },
      defaults: { domain: "new.test", emails: { teacher: "{firstName}@{domain}" } },
      schools: { "001": { usernames: { student: "{districtAbbreviation}.{sourcedId}" } } }
    }
  }] }));
  const csv = createOneRoster({ version: "1.2" });
  function arrival(snapshot: Snapshot) {
    const op = generateStudents({ school: "001", count: 1 });
    const { roster } = unwrap(unwrap(openDistrict(snapshot)).apply({ ...when, effectiveDate: "2025-11-02", operations: [op] }));
    return unwrap(csv.parse(unwrap(csv.write(roster, "zip")))).files["users.csv"]!.rows;
  }
  const edited = arrival(after);
  const original = arrival(sibling.current);
  expect(edited.slice(0, 2)).toStrictEqual(original.slice(0, 2));
  expect(edited[2]).toMatchObject({ sourcedId: "p001", username: "north.p001", email: "p001@new.test" });
  expect(original[2]).toMatchObject({ sourcedId: "student-3", email: "student-3@old.test" });
});

it("rejects unknown school IDs and invalid overrides atomically, with the offending operation and path", () => {
  const district = unwrap(createDistrict(config));
  const before = district.current;
  for (const [schools, code, path] of [
    [{ "1": { domain: "bad.test" } }, "unknown_school", "1"],
    [{ "001": { emails: { student: "{nickname}@school.test" } } }, "unknown_template_variable", "001.emails.student"],
    [{ "001": { sourcedId: "replacement" } }, "unknown_key", "001.sourcedId"]
  ] as const) {
    const result = district.apply({ ...when, operations: [
      { kind: "access", userId: "student-1", enabledUser: "false" },
      { kind: "settings", settings: { schools: JSON.parse(JSON.stringify(schools)) } }
    ] });
    expect(result).toMatchObject({ valid: false, diagnostics: [
      { code, operationIndex: 1, path: "operations[1].settings.schools." + path }
    ] });
    expect(district.current).toBe(before);
  }
});

it("keeps a fixed baseline student when a later grade plan excludes their original grade", () => {
  const district = unwrap(createDistrict({ ...config, schools: [{
    sourcedId: "east", overrides: { students: [{ index: 0, sourcedId: "p001", grade: "12" }] }
  }] }));
  const before = district.current;
  const after = unwrap(district.apply({ ...when, operations: [{
    kind: "settings", settings: {
      defaults: { grades: ["09"] }, idFormats: { student: { kind: "sequence", prefix: "p", padding: 3 } }
    }
  }] }));
  expect(after.roster).toStrictEqual(before.roster);
  const { roster } = unwrap(createRecords(after, generateStudents({ school: "east", count: 1 }), "2025-11-02"));
  expect(roster.files["users.csv"]!.rows).toMatchObject([
    { sourcedId: "p001", grades: ["12"] }, { sourcedId: "p002", grades: ["09"] }
  ]);
});
