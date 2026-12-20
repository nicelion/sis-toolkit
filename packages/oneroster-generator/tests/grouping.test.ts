import { expect, it } from "vitest";
import { createOneRoster } from "@nicelion/oneroster";
import { createDistrict, type Result } from "../src/index.js";

function unwrap<T>(result: Result<T>): T {
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  return result.data;
}

it("pairs siblings across school levels reproducibly without shifting enrollment", () => {
  const config = {
    seed: 89,
    schools: ["02", "05"].map(grade => ({ grades: [grade], counts: { students: 10 } })),
    families: { mode: "realistic" as const, familySizeWeights: { 2: 1 }, gradeGapWeights: { 3: 1 } }
  };
  const snapshot = unwrap(createDistrict(config)).current;
  expect(snapshot.families).toEqual(unwrap(createDistrict(config)).current.families);
  expect(snapshot.families).toHaveLength(10);
  const csv = createOneRoster({ version: "1.2" });
  const zip = unwrap(csv.write(snapshot.roster, "zip"));
  expect(csv.validate(zip).valid).toBe(true);
  const users = unwrap(csv.parse(zip)).files["users.csv"]!.rows;
  for (const family of snapshot.families!) {
    expect(users.filter(user => family.studentIds.includes(user.sourcedId))
      .map(user => [user.primaryOrgSourcedId, user.grades])).toEqual([["school-1", ["02"]], ["school-2", ["05"]]]);
  }
});

it("reports impossible grade gaps and size fallback while capping automatic families", () => {
  const snapshot = unwrap(createDistrict({
    schools: [{ grades: ["KG"], counts: { students: 28 } }],
    families: { mode: "realistic", familySizeWeights: { "5+": 1 }, gradeGapWeights: { 2: 1 } }
  })).current;
  const groups = snapshot.families!;
  expect(new Set(groups.flatMap(group => group.studentIds)).size).toBe(28);
  for (const group of groups) {
    expect(group.studentIds.length).toBeLessThanOrEqual(8);
    if (group.studentIds.length > 1) expect(group.deviations).toContain("gradeGap");
    if (group.studentIds.length < 5) expect(group.deviations).toContain("familySize");
  }
});

it("resolves sibling surnames before addresses while retaining overrides and staff identities", () => {
  const schools = [{
    counts: { students: 3, teachers: 1 },
    overrides: { students: [{ index: 1, familyName: "Archer", email: "reserved@example.org" }] },
    usernames: { student: "{lastName}.{sourcedId}" },
    emails: { student: "{lastName}.{sourcedId}@example.org" }
  }];
  const generate = (sharedSurnameProbability: number, hyphenatedSurnameProbability: number) =>
    unwrap(createDistrict({ schools, families: { mode: "realistic", familySizeWeights: { 3: 1 },
      sharedSurnameProbability, hyphenatedSurnameProbability } })).current.roster.files["users.csv"]!.rows;
  const shared = generate(1, 0);
  expect(shared.filter(row => row.sourcedId.startsWith("student-"))).toMatchObject([
    { familyName: "Archer", email: "archer.student-1@example.org", username: "archer.student-1" },
    { familyName: "Archer", email: "reserved@example.org" },
    { familyName: "Archer", email: "archer.student-3@example.org" }
  ]);
  const distinct = generate(0, 0);
  expect(new Set(distinct.filter(row => row.grades?.length).map(row => row.familyName)).size).toBe(3);
  const hyphenated = generate(1, 1);
  expect(hyphenated.find(row => row.sourcedId === "student-1")!.familyName).toMatch(/^Archer-.+/);
  expect(hyphenated.find(row => row.sourcedId === "student-2")!.familyName).toBe("Archer");
  const teacher = (users: typeof shared) => users.find(row => row.sourcedId === "teacher-1");
  expect(teacher(shared)).toEqual(teacher(hyphenated));
});

it("keeps same-grade siblings together or across schools without changing academic assignments", () => {
  function generate(sameSchoolProbability: number) {
    return unwrap(createDistrict({
      schools: [{}, {}], defaults: { grades: ["04"], counts: { students: 8 } },
      families: { mode: "realistic", familySizeWeights: { 2: 1 }, gradeGapWeights: { 0: 1 }, sameSchoolProbability }
    })).current;
  }
  const same = generate(1);
  const other = generate(0);
  const enrollment = (snapshot: typeof same) => snapshot.roster.files["enrollments.csv"]!.rows;
  const students = (snapshot: typeof same) => snapshot.roster.files["users.csv"]!.rows
    .filter(row => row.grades?.length)
    .map(({ sourcedId, givenName, primaryOrgSourcedId, grades }) => ({ sourcedId, givenName, primaryOrgSourcedId, grades }));
  expect(enrollment(same)).toEqual(enrollment(other));
  expect(students(same)).toEqual(students(other));
  const users = students(same);
  for (const snapshot of [same, other]) {
    for (const family of snapshot.families!) {
      const schools = users.filter(row => family.studentIds.includes(row.sourcedId)).map(row => row.primaryOrgSourcedId);
      expect(new Set(schools).size).toBe(snapshot === same ? 1 : 2);
    }
  }
});

it("always shares the complete surname when requested, including hyphenated surnames", () => {
  const snapshot = unwrap(createDistrict({
    defaults: { counts: { students: 100 } }, schoolCount: 1,
    families: { mode: "realistic", familySizeWeights: { 2: 1 }, sharedSurnameProbability: 1, hyphenatedSurnameProbability: 0.5 }
  })).current;
  const students = snapshot.roster.files["users.csv"]!.rows;
  for (const family of snapshot.families!) {
    expect(new Set(students.filter(row => family.studentIds.includes(row.sourcedId)).map(row => row.familyName)).size).toBe(1);
  }
});
