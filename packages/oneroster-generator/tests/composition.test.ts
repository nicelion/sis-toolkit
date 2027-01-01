import { expect, it } from "vitest";
import { createOneRoster } from "@nicelion/oneroster";
import { createDistrict, familyReport, resolveFamilyRole, type FamilySettings, type Result } from "../src/index.js";

function unwrap<T>(result: Result<T>): T {
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  return result.data;
}

function baseline(settings: Partial<FamilySettings>, students = 3) {
  return unwrap(createDistrict({
    schools: [{ grades: ["03"], counts: { students } }],
    families: { mode: "realistic", familySizeWeights: { 3: 1 }, studentsWithoutContacts: 0, overlappingAdults: 0, ...settings }
  })).current;
}

it("exports different contacts for blended siblings without granting links through membership", () => {
  const snapshot = baseline({ compositionWeights: { blended: 1 } });
  const family = snapshot.families![0]!;
  expect(family.composition).toBe("blended");
  const csv = createOneRoster({ version: "1.2" });
  const zip = unwrap(csv.write(snapshot.roster, "zip"));
  expect(csv.validate(zip).valid).toBe(true);
  const { files } = unwrap(csv.parse(zip));
  const agents = (id: string) => files["users.csv"]!.rows.find(row => row.sourcedId === id)!.agentSourcedIds?.map(String);
  const [first, second] = family.studentIds;
  expect(agents(first!)).not.toEqual(agents(second!));
  for (const child of family.studentIds) {
    for (const adult of family.adultIds) {
      const linked = family.relationships.some(pair => pair.studentId === child && pair.adultId === adult);
      expect(agents(child)?.includes(adult)).toBe(linked);
      expect(agents(adult)?.includes(child)).toBe(linked);
    }
  }
});

it("resolves roles per pair, including custom labels and explicit overrides", () => {
  const mappings = { godparent: "relative" } as const;
  expect(resolveFamilyRole({ relationship: "godparent", guardian: true }, mappings)).toBe("relative");
  expect(resolveFamilyRole({ relationship: "godparent", guardian: true, role: "guardian" }, mappings)).toBe("guardian");
  expect(resolveFamilyRole({ relationship: "grandmother", guardian: true })).toBe("guardian");
  expect(resolveFamilyRole({ relationship: "grandmother", guardian: false })).toBe("relative");
  expect(resolveFamilyRole({ relationship: "mother", guardian: true })).toBe("parent");
  expect(resolveFamilyRole({ relationship: "fosterParent", guardian: false })).toBe("guardian");
  expect(resolveFamilyRole({ relationship: "unmapped", guardian: true })).toBeUndefined();
});

it("varies guardianship within an extended family and keeps distinct school roles", () => {
  const snapshot = baseline({ compositionWeights: { parentsAndExtendedFamily: 1 } });
  const family = snapshot.families![0]!;
  const relative = family.relationships.find(pair => pair.role === "relative")!;
  const roles = snapshot.roster.files["roles.csv"]!.rows.filter(role => role.userSourcedId === relative.adultId);
  expect(roles.map(row => row.role).sort()).toEqual(["guardian", "relative"]);
  expect(roles.filter(row => row.roleType === "primary")).toHaveLength(1);
});

it("shares an adult across families while keeping the other adults' contacts separate", () => {
  const saved = baseline({ compositionWeights: { blended: 1 }, overlappingAdults: 1 }, 6);
  const [a, b] = saved.families!;
  const shared = a!.adultIds.filter(id => b!.adultIds.includes(id));
  expect(shared.length).toBeGreaterThan(0);
  for (const id of shared) {
    const links = saved.roster.files["users.csv"]!.rows.find(row => row.sourcedId === id)!.agentSourcedIds;
    const pairs = saved.families!.flatMap(family => family.relationships.filter(pair => pair.adultId === id));
    expect(links).toEqual(pairs.map(pair => pair.studentId));
  }
});

it("keeps students without contacts in their family without creating adult users or roles", () => {
  const saved = baseline({ studentsWithoutContacts: 1 });
  expect(saved.families![0]).toMatchObject({ adultIds: [], relationships: [] });
  expect(saved.roster.files["users.csv"]!.rows.some(row => row.agentSourcedIds?.length)).toBe(false);
});

it("includes same-sex and adoptive parents in seeded two-parent families", () => {
  const saved = baseline({ compositionWeights: { twoSharedParents: 1 } }, 300);
  const labels = saved.families!.map(family => family.relationships
    .filter(pair => pair.studentId === family.studentIds[0]).map(pair => pair.relationship));
  expect(labels.flat()).toContain("adoptiveParent");
  expect(labels.some(([a, b]) => a === b && (a === "mother" || a === "father"))).toBe(true);
});

it("redistributes composition weights within the adult limit and reports forced fallback", () => {
  const mixed = baseline({ maxAdults: 1, compositionWeights: { singleParent: 1, twoSharedParents: 999 } });
  expect(mixed.families![0]!.composition).toBe("singleParent");
  const forced = baseline({ maxAdults: 1, compositionWeights: { twoSharedParents: 1 } });
  expect(forced.families![0]!.composition).toBe("singleParent");
  expect(familyReport(forced).notes.join(" ")).toContain("adult limit");
});
