import { expect, it } from "vitest";
import { createOneRoster } from "@nicelion/oneroster";
import { createDistrict, type DistrictConfig, type Result, type Operation } from "../src/index.js";
import sarah from "../examples/sarah.json" with { type: "json" };

function unwrap<T>(result: Result<T>): T {
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  return result.data;
}

const transfer = { kind: "school-transfer", userId: "emma", sourceSchoolId: "lincoln", destinationSchoolId: "washington" } as const;

it.each([false, true])("keeps Sarah's roles until the last qualifying child leaves (metadata %s)", enabled => {
  const config = structuredClone(sarah) as DistrictConfig;
  const district = unwrap(createDistrict({ ...config, families: { ...config.families!, metadata: { relationships: enabled, ids: enabled } } }));
  const baseline = district.current;
  const staff = baseline.roster.files["users.csv"]!.rows.find(row => row.sourcedId === "sarah");
  const roles = baseline.roster.files["roles.csv"]!.rows.filter(row => row.userSourcedId === "sarah");
  const ended = new Map<string, string>();
  function step(day: number, operation: Operation, ending?: number) {
    const previous = district.current;
    const effectiveDate = "2025-10-0" + day;
    const modifiedAt = effectiveDate + "T12:00:00.000Z";
    const preview = unwrap(district.preview({ effectiveDate, modifiedAt, operations: [operation] }));
    expect(district.current).toBe(previous);
    const current = unwrap(district.commit(preview));
    expect(current).toEqual(preview.snapshot);
    expect(current.families).toEqual(baseline.families);
    const csv = createOneRoster({ version: "1.2" });
    const bulk = unwrap(csv.write(current.roster, "zip"));
    expect(csv.validate(bulk).valid).toBe(true);
    const { files } = unwrap(csv.parse(bulk));
    expect(files["users.csv"]!.rows.find(row => row.sourcedId === "mia")?.agentSourcedIds).toEqual([]);
    expect(current.roster.files["users.csv"]!.rows.find(row => row.sourcedId === "sarah")).toEqual(staff);
    const receiver = createOneRoster({ version: "1.2", receiverSnapshot: previous.roster });
    const delta = unwrap(receiver.write(unwrap(district.deltaSince(previous)), "zip"));
    expect(receiver.validate(delta).valid).toBe(true);
    const changes = unwrap(receiver.parse(delta)).files["roles.csv"]!.rows.filter(row => row.userSourcedId === "sarah");
    const role = ending === undefined ? undefined : roles[ending]!;
    if (role) ended.set(role.sourcedId, effectiveDate);
    expect(changes).toMatchObject(role ? [{ sourcedId: role.sourcedId, status: "active", dateLastModified: modifiedAt, endDate: effectiveDate }] : []);
    expect(files["roles.csv"]!.rows.filter(row => row.userSourcedId === "sarah")
      .map(row => [row.sourcedId, row.endDate])).toEqual(roles.map(row => [row.sourcedId, ended.get(row.sourcedId)]));
  }
  step(1, transfer);
  step(2, { kind: "departure", users: { ids: ["ethan"] } }, 1);
  step(3, { kind: "graduation", users: { ids: ["noah"] } }, 2);
  step(4, { kind: "departure", users: { ids: ["ava"] } });
  step(5, { kind: "departure", users: { ids: ["emma"] } }, 3);
});

it("moves a sole contact's responsibility and disables access on the child's graduation", () => {
  const district = unwrap(createDistrict({
    schools: [{ sourcedId: "lincoln", counts: { students: 1 } }, { sourcedId: "washington", counts: { students: 0 } }],
    defaults: { grades: ["03"] },
    families: { mode: "realistic", explicit: [{
      id: "lee", composition: "singleParent",
      students: [{ sourcedId: "emma", schoolIndex: 0, grade: "03" }],
      adults: [{ sourcedId: "lee" }],
      relationships: [{ adultId: "lee", studentId: "emma", relationship: "mother", guardian: true }]
    }] }
  }));
  const moved = unwrap(district.apply({ effectiveDate: "2025-10-01", modifiedAt: "2025-10-01T12:00:00.000Z", operations: [transfer] }));
  expect(moved.roster.files["roles.csv"]!.rows.filter(row => row.userSourcedId === "lee")).toMatchObject([
    { orgSourcedId: "lincoln", endDate: "2025-10-01" },
    { orgSourcedId: "washington", beginDate: "2025-10-01", role: "parent", roleType: "primary" }
  ]);
  const contact = moved.roster.files["users.csv"]!.rows.find(row => row.sourcedId === "lee")!;
  expect(contact).toMatchObject({ enabledUser: true, agentSourcedIds: ["emma"] });
  const final = unwrap(district.apply({ effectiveDate: "2025-10-02", modifiedAt: "2025-10-02T12:00:00.000Z",
    operations: [{ kind: "graduation", users: { ids: ["emma"] } }] }));
  expect(final.roster.files["users.csv"]!.rows.find(row => row.sourcedId === "lee")).toEqual({ ...contact, enabledUser: false });
  expect(final.families).toEqual(moved.families);
});

it("promotes the remaining guardian role while explicit removals produce tombstones", () => {
  const district = unwrap(createDistrict({
    schools: [{ sourcedId: "lincoln", counts: { students: 2 } }],
    defaults: { grades: ["03"] },
    families: { mode: "realistic", explicit: [{
      id: "lee", composition: "blended",
      students: ["emma", "noah"].map(sourcedId => ({ sourcedId, schoolIndex: 0, grade: "03" })),
      adults: [{ sourcedId: "lee" }],
      relationships: [
        { adultId: "lee", studentId: "emma", relationship: "mother", guardian: true },
        { adultId: "lee", studentId: "noah", relationship: "legalGuardian", guardian: true }
      ]
    }] }
  }));
  const before = district.current;
  const current = unwrap(district.apply({ effectiveDate: "2025-10-01", modifiedAt: "2025-10-01T12:00:00.000Z",
    operations: [{ kind: "delete", file: "users.csv", sourcedId: "emma" }] }));
  expect(current.roster.files["roles.csv"]!.rows.filter(row => row.userSourcedId === "lee")).toMatchObject([
    { role: "parent", endDate: "2025-10-01", roleType: "secondary" },
    { role: "guardian", roleType: "primary" }
  ]);
  const receiver = createOneRoster({ version: "1.2", receiverSnapshot: before.roster });
  const zip = unwrap(receiver.write(unwrap(district.deltaSince(before)), "zip"));
  expect(receiver.validate(zip).valid).toBe(true);
  const files = unwrap(receiver.parse(zip)).files;
  expect(files["users.csv"]!.rows.find(row => row.sourcedId === "emma")?.status).toBe("tobedeleted");
  expect(files["roles.csv"]!.rows.find(row => row.role === "parent")?.status).toBe("active");
});
