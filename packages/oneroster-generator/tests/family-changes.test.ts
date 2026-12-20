import { expect, it } from "vitest";
import { createOneRoster } from "@nicelion/oneroster";
import { createDistrict, generateParents, generateStudents, runSimulation, simulationVersions, type DistrictConfig, type Result, type Snapshot } from "../src/index.js";
import sarah from "../examples/sarah.json" with { type: "json" };

function unwrap<T>(result: Result<T>): T {
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  return result.data;
}

function setup() {
  const config = structuredClone(sarah) as DistrictConfig;
  config.families!.metadata = { relationships: true, ids: true };
  config.families!.explicit![0]!.adults.push({ sourcedId: "jo" });
  config.families!.explicit![0]!.relationships.push({ studentId: "ava", adultId: "jo", relationship: "father", guardian: true });
  return unwrap(createDistrict(config));
}

function user(snapshot: Snapshot, id: string) {
  return snapshot.roster.files["users.csv"]!.rows.find(row => row.sourcedId === id)!;
}

const date = { effectiveDate: "2025-10-01", modifiedAt: "2025-10-01T12:00:00.000Z" };
const step = { kind: "set-family-link", studentId: "mia", adultId: "jo", relationship: "stepparent", guardian: false } as const;

it("previews a stepparent link without changing siblings or the saved revision", () => {
  const district = setup();
  const before = district.current;
  const preview = unwrap(district.preview({ ...date, operations: [step] }));
  expect(preview.changes).toContainEqual(expect.objectContaining({
    sourcedId: "mia", before: expect.objectContaining({ agentSourcedIds: [] }),
    after: expect.objectContaining({ agentSourcedIds: ["jo"], "metadata.familyRelationships": '{"jo":"stepparent"}' })
  }));
  expect(district.current).toBe(before);
  const after = unwrap(district.commit(preview));
  expect(user(after, "jo")).toEqual({ ...user(before, "jo"), agentSourcedIds: ["ava", "mia"] });
  expect(user(after, "emma")).toEqual(user(before, "emma"));
  expect(after.roster.files["roles.csv"]!.rows.filter(row => row.userSourcedId === "jo" && row.orgSourcedId === "lincoln")).toMatchObject([
    { role: "parent", beginDate: date.effectiveDate, orgSourcedId: "lincoln" }
  ]);
});

it("replaces a guardian atomically, preserving the teacher's other responsibilities and replaying the same changes", () => {
  const district = setup();
  const before = district.current;
  const remove = { kind: "remove-family-link", studentId: "noah", adultId: "sarah" } as const;
  const add = { ...step, studentId: "noah", relationship: "legalGuardian", guardian: true };
  expect(district.apply({ ...date, operations: [remove, { ...add, adultId: "mia" }] })).toMatchObject({
    valid: false, diagnostics: [{ operationIndex: 1, code: "invalid_adult" }]
  });
  expect(district.current).toBe(before);
  const scenario = { ...date, operations: [remove, add] };
  const after = unwrap(district.apply(scenario));
  expect(user(after, "noah").agentSourcedIds).toEqual(["jo"]);
  expect(user(after, "sarah")).toEqual({ ...user(before, "sarah"), agentSourcedIds: ["emma", "ethan", "ava"] });
  const replay = unwrap(runSimulation(JSON.parse(JSON.stringify({
    schemaVersion: 1, versions: simulationVersions, start: { kind: "snapshot", snapshot: before }, steps: [scenario]
  }))));
  expect(replay.final).toEqual(after);
  const csv = createOneRoster({ version: "1.2" });
  const bulk = unwrap(csv.write(after.roster, "zip"));
  expect(csv.validate(bulk).valid).toBe(true);
  expect(unwrap(csv.parse(bulk)).files["users.csv"]!.rows.find(row => row.sourcedId === "noah"))
    .toMatchObject({ "metadata.familyRelationships": '{"jo":"legalGuardian"}' });
  const receiver = createOneRoster({ version: "1.2", receiverSnapshot: before.roster });
  const zip = unwrap(receiver.write(unwrap(district.deltaSince(before)), "zip"));
  expect(receiver.validate(zip).valid).toBe(true);
  expect(unwrap(receiver.parse(zip)).files["roles.csv"]!.rows).toMatchObject([
    { userSourcedId: "sarah", role: "guardian", status: "active", endDate: date.effectiveDate, dateLastModified: date.modifiedAt },
    { userSourcedId: "jo", role: "guardian", status: "active", beginDate: date.effectiveDate, dateLastModified: date.modifiedAt }
  ]);
});

it("reactivates a former contact without replacing their identity", () => {
  const district = setup();
  const jo = user(district.current, "jo");
  const removed = unwrap(district.apply({ ...date, operations: [{ kind: "remove-family-link", studentId: "ava", adultId: "jo" }] }));
  expect(user(removed, "jo")).toEqual({ ...jo, enabledUser: false, agentSourcedIds: [] });
  const restored = unwrap(district.apply({ effectiveDate: "2025-11-01", modifiedAt: "2025-11-01T00:00:00.000Z", operations: [step] }));
  expect(user(restored, "jo")).toEqual({ ...jo, agentSourcedIds: ["mia"] });
});

it("moves a sibling's own contacts without copying another child's links", () => {
  const district = setup();
  const before = unwrap(district.apply({ ...date, operations: [generateStudents({
    school: "lincoln", count: 1, parentsPerStudent: 1, overrides: [{ index: 0, sourcedId: "sam" }]
  })] }));
  const [adultId] = user(before, "sam").agentSourcedIds!;
  const after = unwrap(district.apply({ ...date, operations: [{ kind: "link-sibling", studentId: "sam", siblingId: "mia" }] }));
  const lee = after.families!.find(row => row.id === "lee")!;
  expect(lee.studentIds).toContain("sam");
  expect(lee.relationships).toContainEqual(expect.objectContaining({ studentId: "sam", adultId }));
  expect(user(after, "sam")).toEqual({ ...user(before, "sam"), "metadata.familyIds": '["lee"]' });
  expect(user(after, "mia")).toEqual(user(before, "mia"));
  expect(after.roster.files["roles.csv"]).toEqual(before.roster.files["roles.csv"]);
});

it("changes only the surname, keeping staff credentials and the original family history", () => {
  const district = setup();
  const before = district.current;
  const after = unwrap(district.apply({ ...date, operations: [{ kind: "change-surname", userId: "sarah", familyName: "Lee-Smith" }] }));
  expect(user(after, "sarah")).toEqual({ ...user(before, "sarah"), familyName: "Lee-Smith" });
  expect(user(before, "sarah").familyName).toBe("Lee");
  expect(after.families).toEqual(before.families);
});

it("patches future family preferences without replaying baseline reservations", () => {
  const district = setup();
  const before = district.current;
  const after = unwrap(district.apply({ ...date, operations: [
    { kind: "settings", settings: { families: { existingFamilyProbability: 1, staffParents: 0 } } }
  ] }));
  expect(after.settings.families).toMatchObject({ existingFamilyProbability: 1, staffParents: 0, metadata: { ids: true, relationships: true } });
  expect(after.settings.families!.explicit).toBeUndefined();
  expect(after.roster).toEqual(before.roster);
});

it("ends the last guardian assignment even when the adult ID changed earlier in the scenario", () => {
  const district = setup();
  const after = unwrap(district.apply({ ...date, operations: [
    { kind: "replace-user-id", userId: "sarah", newSourcedId: "newSarah", receiverExpectation: "Recognize Sarah" },
    { kind: "remove-family-link", studentId: "noah", adultId: "newSarah" }
  ] }));
  expect(after.roster.files["roles.csv"]!.rows.find(row => row.userSourcedId === "newSarah" && row.role === "guardian")?.endDate).toBe(date.effectiveDate);
});

it("records a parent arrival for each linked student without assuming guardianship", () => {
  const district = setup();
  const after = unwrap(district.apply({ ...date, operations: [
    generateParents({ school: "lincoln", count: 1, studentIds: ["mia", "noah"] })
  ] }));
  const lee = after.families![0]!;
  expect(lee.adultIds).toContain("parent-1");
  for (const studentId of ["mia", "noah"]) {
    expect(lee.relationships).toContainEqual({ studentId, adultId: "parent-1", relationship: "parent", role: "parent" });
    expect(JSON.parse(String(user(after, studentId)["metadata.familyRelationships"]))["parent-1"]).toBe("parent");
  }
});

it("leaves no parent assignment when a new link is removed in the same scenario", () => {
  const district = setup();
  const result = district.apply({ ...date, operations: [
    generateStudents({ school: "lincoln", count: 1, parentsPerStudent: 1, overrides: [{ index: 0, sourcedId: "new" }] }),
    { kind: "remove-family-link", studentId: "new", adultId: "parent-1" }
  ] });
  expect(result).toMatchObject({ valid: false, diagnostics: expect.arrayContaining([expect.objectContaining({ code: "missing_role" })]) });
  expect(district.current.revision).toBe(0);
});
