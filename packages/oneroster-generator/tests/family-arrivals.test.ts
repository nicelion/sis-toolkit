import { expect, it } from "vitest";
import { createOneRoster } from "@nicelion/oneroster";
import { createDistrict, generateStudents, openDistrict, type FamilySettings, type Result, type StudentInput } from "../src/index.js";

function unwrap<T>(result: Result<T>) {
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  return result.data;
}

function district(settings: Partial<FamilySettings> = {}) {
  return unwrap(createDistrict({
    schools: [{ sourcedId: "east", overrides: { students: [{ index: 0, familyName: "Lee" }] } }, { sourcedId: "west", counts: { students: 0 } }],
    defaults: { counts: { students: 1, teachers: 0, admins: 0, classes: 1 } },
    families: { mode: "realistic", compositionWeights: { singleParent: 1 }, studentsWithoutContacts: 0, ...settings }
  }));
}

const dates = { effectiveDate: "2025-10-01", modifiedAt: "2025-10-01T12:00:00.000Z" };
function arrive(session: ReturnType<typeof district>, input: Partial<StudentInput>) {
  const before = session.current;
  const scenario = { ...dates, operations: [generateStudents({ school: "west", count: 1, ...input })] };
  const preview = unwrap(session.preview(scenario));
  expect(session.current).toBe(before);
  const after = unwrap(session.commit(preview));
  expect(after).toEqual(preview.snapshot);
  expect(unwrap(unwrap(openDistrict(JSON.parse(JSON.stringify(before)))).apply(scenario))).toEqual(after);
  const csv = createOneRoster({ version: "1.2" });
  for (const source of [after.roster, unwrap(session.deltaSince(before))]) {
    const zip = unwrap(csv.write(source, "zip"));
    expect(csv.validate(zip).valid).toBe(true);
    unwrap(csv.parse(zip));
  }
  return after;
}

it("joins cross-school siblings to the selected family, reusing one dated adult role", () => {
  const session = district();
  const family = session.current.families![0]!;
  const adult = family.adultIds[0]!;
  const after = arrive(session, { count: 2, family: { strategy: "existing", familyId: family.id } });
  const joined = after.families![0]!;
  expect(joined.studentIds).toHaveLength(3);
  const files = after.roster.files;
  const user = (id: string) => files["users.csv"]!.rows.find(row => row.sourcedId === id);
  expect(user(adult)?.agentSourcedIds).toEqual(joined.studentIds);
  for (const id of joined.studentIds) expect(user(id)).toMatchObject({ familyName: "Lee", agentSourcedIds: [adult] });
  expect(files["roles.csv"]!.rows.filter(row => row.userSourcedId === adult)).toMatchObject([
    { orgSourcedId: "east" }, { orgSourcedId: "west", role: "parent", roleType: "primary", beginDate: dates.effectiveDate }
  ]);
});

it("starts a distinct family with the configured composition and preserves explicit surnames", () => {
  const session = district({ compositionWeights: { grandparentLed: 1 } });
  const before = session.current;
  const after = arrive(session, { family: { strategy: "new" }, overrides: [{ index: 0, familyName: "Chan" }] });
  expect(after.families).toHaveLength(2);
  expect(after.families![0]).toEqual(before.families![0]);
  const family = after.families![1]!;
  expect(family.composition).toBe("grandparentLed");
  expect(family.relationships).toMatchObject([{ role: "guardian" }]);
  expect(after.roster.files["users.csv"]!.rows.filter(user => family.studentIds.includes(user.sourcedId)
    || family.adultIds.includes(user.sourcedId)).map(row => row.familyName)).toEqual(["Chan", "Chan"]);
});

it("defaults to 20% and automatically joins eligible families up to the child limit", () => {
  expect(district().current.settings.families?.existingFamilyProbability).toBe(0.2);
  const session = district({ existingFamilyProbability: 1 });
  const after = arrive(session, { count: 8 });
  expect(after.families!.map(f => f.studentIds.length)).toEqual([8, 1]);
  const separate = arrive(district({ existingFamilyProbability: 0 }), { family: { strategy: "automatic" } });
  expect(separate.families!.map(f => f.studentIds.length)).toEqual([1, 1]);
});

it("reactivates a returning adult without reopening the ended role", () => {
  const session = district();
  const family = session.current.families![0]!;
  const id = family.adultIds[0]!;
  const before = unwrap(session.apply({
    effectiveDate: "2025-09-01", modifiedAt: "2025-09-01T12:00:00.000Z",
    operations: [{ kind: "departure", users: { ids: [...family.studentIds, id] } }]
  }));
  expect(before.roster.files["users.csv"]!.rows.find(row => row.sourcedId === id)?.enabledUser).toBe(false);
  const after = arrive(session, { school: "east", family: { strategy: "existing", familyId: family.id } });
  expect(after.roster.files["users.csv"]!.rows.filter(row => row.sourcedId === id)).toMatchObject([{ enabledUser: true }]);
  expect(after.roster.files["roles.csv"]!.rows.filter(row => row.userSourcedId === id)).toMatchObject([
    { endDate: "2025-09-01" }, { beginDate: dates.effectiveDate, roleType: "primary" }
  ]);
});

it("rolls back earlier joins if the selected family is missing or conflicts with a parent count", () => {
  const session = district();
  const before = session.current;
  const join = generateStudents({ school: "west", count: 1, family: { strategy: "existing", familyId: before.families![0]!.id } });
  for (const op of [generateStudents({ school: "west", count: 1, family: { strategy: "existing", familyId: "unknown" } }),
    { ...join, parentsPerStudent: 1 }]) {
    expect(session.apply({ ...dates, operations: [join, op] })).toMatchObject({
      valid: false, diagnostics: [expect.objectContaining({ operationIndex: 1 })]
    });
    expect(session.current).toBe(before);
  }
});

it("keeps a primary family for explicit parent counts, including contact-free students", () => {
  for (const parentsPerStudent of [0, 1, 3]) {
    const after = arrive(district(), { parentsPerStudent });
    expect(after.families).toHaveLength(2);
    expect(after.families![1]!.adultIds).toHaveLength(parentsPerStudent);
    expect(after.families![1]!.relationships).toHaveLength(parentsPerStudent);
  }
});

it("copies one sibling's individual links without granting every adult in the family access", () => {
  const session = unwrap(createDistrict({
    schools: [{ sourcedId: "east", grades: ["02"], counts: { students: 2 } }, { sourcedId: "west", counts: { students: 0 } }],
    families: { mode: "realistic", metadata: { ids: true, relationships: true }, explicit: [{
      id: "selected", composition: "blended",
      students: ["ava", "ben"].map(sourcedId => ({ schoolIndex: 0, grade: "02", sourcedId })),
      adults: [{ sourcedId: "jo" }, { sourcedId: "sam" }],
      relationships: [
        { studentId: "ava", adultId: "jo", relationship: "aunt", guardian: true },
        { studentId: "ben", adultId: "sam", relationship: "parent", guardian: false }
      ]
    }] }
  }));
  const before = session.current.roster.files["users.csv"]!.rows.find(row => row.sourcedId === "sam");
  const after = arrive(session, { family: { strategy: "existing", familyId: "selected" }, overrides: [{ index: 0, sourcedId: "alex" }] });
  const users = after.roster.files["users.csv"]!.rows;
  expect(users.find(row => row.sourcedId === "sam")).toEqual(before);
  expect(users.find(row => row.sourcedId === "alex")).toMatchObject({
    agentSourcedIds: ["jo"], "metadata.familyRelationships": '{"jo":"aunt"}', "metadata.familyIds": '["selected"]'
  });
  expect(after.families![0]!.relationships.at(-1)).toEqual({
    studentId: "alex", adultId: "jo", relationship: "aunt", guardian: true, role: "guardian"
  });
});

it("can reuse an active staff member for a newly arriving family", () => {
  const session = unwrap(createDistrict({
    schools: [{ sourcedId: "west", counts: { students: 0, teachers: 1, admins: 0 } }],
    families: { mode: "realistic", staffParents: 1, compositionWeights: { singleParent: 1 }, studentsWithoutContacts: 0 }
  }));
  const teacher = session.current.roster.files["users.csv"]!.rows[0]!;
  const after = arrive(session, { family: { strategy: "new" } });
  expect(after.families![0]!.adultIds).toEqual([teacher.sourcedId]);
  expect(after.roster.files["users.csv"]!.rows[0]).toEqual({ ...teacher, agentSourcedIds: after.families![0]!.studentIds });
  expect(after.roster.files["roles.csv"]!.rows.filter(row => row.userSourcedId === teacher.sourcedId)).toMatchObject([
    { role: "teacher", roleType: "primary" }, { role: "parent", roleType: "secondary" }
  ]);
});
