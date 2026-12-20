import { expect, it } from "vitest";
import { createOneRoster } from "@nicelion/oneroster";
import { createDistrict, openDistrict, type DistrictConfig, type Result } from "../src/index.js";

function unwrap<T>(result: Result<T>): T {
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  return result.data;
}

const fixture: DistrictConfig = {
  schools: [
    { grades: ["01", "02"], counts: { students: 2 } },
    { grades: ["06"], counts: { students: 2 } }
  ],
  families: {
    mode: "realistic",
    explicit: [{
      id: "family-1", composition: "singleParent",
      students: [
        { schoolIndex: 0, grade: "02", sourcedId: "ava", givenName: "Ava", familyName: "Lee" },
        { schoolIndex: 1, grade: "06", sourcedId: "ben", givenName: "Ben", familyName: "Wu" }
      ],
      adults: [{ sourcedId: "jo", givenName: "Jo", familyName: "Wu" }],
      relationships: [{ studentId: "ava", adultId: "jo", relationship: "mother", guardian: true }]
    }, {
      id: "another", composition: "otherGuardians",
      students: [{ schoolIndex: 1, grade: "06", sourcedId: "max" }],
      adults: [{ ref: "jo" }],
      relationships: [{ studentId: "max", adultId: "jo", relationship: "aunt", guardian: true }]
    }]
  }
};

it.each([1, 92])("reserves cross-school siblings and a shared contact across seeds (%i)", seed => {
  const current = unwrap(createDistrict({ ...fixture, seed })).current;
  const saved = unwrap(openDistrict(JSON.parse(JSON.stringify(current)))).current;
  expect(saved.families).toHaveLength(3);
  expect(saved.families![0]).toMatchObject({ id: "family-1", studentIds: ["ava", "ben"], relationships: [{ role: "parent" }] });
  expect(saved.families![1]).toMatchObject({ id: "another", relationships: [{ role: "guardian" }] });
  const csv = createOneRoster({ version: "1.2" });
  const zip = unwrap(csv.write(saved.roster, "zip"));
  expect(csv.validate(zip).valid).toBe(true);
  const { files } = unwrap(csv.parse(zip));
  const users = files["users.csv"]!.rows;
  expect(users.filter(u => u.sourcedId === "jo")).toMatchObject([{ givenName: "Jo", familyName: "Wu", agentSourcedIds: ["ava", "max"] }]);
  expect(users.find(u => u.sourcedId === "ben")).toMatchObject({ givenName: "Ben", familyName: "Wu", agentSourcedIds: [] });
  expect(users.find(u => u.sourcedId === "ava")).toMatchObject({ givenName: "Ava", familyName: "Lee", grades: ["02"], agentSourcedIds: ["jo"] });
  expect(users.filter(u => u.grades.length).map(u => [u.primaryOrgSourcedId, ...u.grades])).toEqual([
    ["school-1", "01"], ["school-1", "02"], ["school-2", "06"], ["school-2", "06"]
  ]);
});

it("reports bad placements, duplicate memberships, missing references and unmapped relationships together", () => {
  const invalid = structuredClone(fixture);
  const [first, second] = invalid.families!.explicit!;
  second!.id = first!.id;
  second!.adults = [{ ref: "missing" }];
  first!.students[0]!.grade = "04";
  first!.students[1]!.schoolIndex = 2;
  first!.relationships.push({ ...first!.relationships[0]!, relationship: "neighbor" });
  const result = createDistrict(invalid);
  expect(result.valid).toBe(false);
  expect(result.diagnostics.map(d => d.path)).toEqual(expect.arrayContaining([
    "families.explicit[0].students[0].grade", "families.explicit[0].students[1].schoolIndex",
    "families.explicit[0].relationships[1]", "families.explicit[0].relationships[1].relationship",
    "families.explicit[1].id", "families.explicit[1].adults[0].ref", "families.explicit[1].relationships[0].adultId"
  ]));
});

it("allows explicit families above both automatic limits without growing the school", () => {
  const students = Array.from({ length: 9 }, (_, i) => ({ sourcedId: "child-" + i, schoolIndex: 0, grade: "07" }));
  const adults = Array.from({ length: 7 }, (_, i) => ({ sourcedId: "contact-" + i }));
  const config: DistrictConfig = {
    schools: [{ grades: ["07"], counts: { students: 9 } }],
    families: { mode: "realistic", explicit: [{
      id: "large", composition: "parentsAndExtendedFamily", students, adults,
      relationships: adults.map(({ sourcedId }, i) => ({
        studentId: "child-" + i, adultId: sourcedId, relationship: "otherRelative", guardian: false
      }))
    }] }
  };
  const saved = unwrap(createDistrict(config)).current;
  expect(saved.families).toHaveLength(1);
  expect(saved.families![0]!.studentIds).toHaveLength(9);
  expect(saved.families![0]!.adultIds).toHaveLength(7);
  expect(saved.roster.files["roles.csv"]!.rows.filter(row => row.role === "student")).toHaveLength(9);
  students.push({ schoolIndex: 0, grade: "07", sourcedId: "extra" });
  expect(createDistrict(config)).toMatchObject({ valid: false, diagnostics: [{ code: "invalid_placement" }] });
});

it("does not reserve baseline positions again when future grade settings change", () => {
  const district = unwrap(createDistrict(fixture));
  const baseline = district.current;
  const after = unwrap(district.apply({
    effectiveDate: "2025-11-01", modifiedAt: "2025-11-01T00:00:00.000Z",
    operations: [{ kind: "settings", settings: { schools: { "school-1": { grades: ["03"] } } } }]
  }));
  expect(unwrap(openDistrict(JSON.parse(JSON.stringify(after)))).current.families).toEqual(baseline.families);
  expect(after.roster).toEqual(baseline.roster);
});
