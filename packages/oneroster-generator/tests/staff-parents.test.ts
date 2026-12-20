import { expect, it } from "vitest";
import { createOneRoster } from "@nicelion/oneroster";
import { createDistrict, openDistrict, type DistrictConfig, type Result } from "../src/index.js";
import sarah from "../examples/sarah.json" with { type: "json" };

function unwrap<T>(result: Result<T>): T {
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  return result.data;
}

it("keeps Sarah's staff identity and four reciprocal links across schools after reopening and bulk export", () => {
  const baseline = unwrap(createDistrict(sarah as DistrictConfig)).current;
  const { current } = unwrap(openDistrict(JSON.parse(JSON.stringify(baseline))));
  const csv = createOneRoster({ version: "1.2" });
  const zip = unwrap(csv.write(current.roster, "zip"));
  expect(csv.validate(zip).valid).toBe(true);
  const { files } = unwrap(csv.parse(zip));
  const users = files["users.csv"]!.rows;
  const children = ["emma", "ethan", "noah", "ava"];
  expect(users.filter(u => u.sourcedId === "sarah")).toMatchObject([{
    givenName: "Sarah", familyName: "Lee", username: "slee", email: "slee@example.org",
    primaryOrgSourcedId: "lincoln", agentSourcedIds: children
  }]);
  for (const child of children) expect(users.find(u => u.sourcedId === child)?.agentSourcedIds).toEqual(["sarah"]);
  expect(users.find(u => u.sourcedId === "mia")?.agentSourcedIds).toEqual([]);
  const roles = files["roles.csv"]!.rows.filter(row => row.userSourcedId === "sarah");
  expect(roles).toMatchObject([
    { orgSourcedId: "lincoln", role: "teacher", roleType: "primary" },
    { orgSourcedId: "lincoln", role: "parent", roleType: "secondary" },
    { orgSourcedId: "lincoln", role: "guardian", roleType: "secondary" },
    { orgSourcedId: "washington", role: "parent", roleType: "primary" }
  ]);
});

it("samples eligible staff by seed and preserves their identities when reuse changes", () => {
  function generate(staffParents?: number) {
    const { files } = unwrap(createDistrict({
      seed: 38, schools: [{ counts: { students: 240, teachers: 150, admins: 10 } }],
      families: {
        mode: "realistic", familySizeWeights: { 1: 1 }, compositionWeights: { singleParent: 1 },
        staffParents, studentsWithoutContacts: 0, overlappingAdults: 0
      }
    })).current.roster;
    const ids = new Set(files["roles.csv"]!.rows.filter(r => r.role === "teacher" || r.role === "siteAdministrator")
      .map(r => r.userSourcedId));
    const staff = files["users.csv"]!.rows.filter(u => ids.has(u.sourcedId));
    return {
      identities: staff.map(({ agentSourcedIds, ...user }) => user),
      parents: staff.filter(u => u.agentSourcedIds?.length).map(u => u.sourcedId)
    };
  }
  const defaults = generate();
  expect(defaults.parents.length).toBeGreaterThan(10);
  expect(defaults.parents.length).toBeLessThan(40);
  expect(generate(0.15)).toEqual(defaults);
  expect(generate(0)).toEqual({ identities: defaults.identities, parents: [] });
  expect(generate(1).parents).toHaveLength(160);
});
