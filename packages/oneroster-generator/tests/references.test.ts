import { expect, it } from "vitest";
import { createOneRoster } from "@nicelion/oneroster";
import { createDistrict, generateStudents, openDistrict, type Result, type Scenario } from "../src/index.js";

function unwrap<T>(result: Result<T>) {
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  return result.data;
}

const dates = { effectiveDate: "2025-10-01", modifiedAt: "2025-10-01T12:00:00.000Z" };
const school = { kind: "create-school", name: "West Annex", abbreviation: "WA", ref: "newWest" } as const;
const students = generateStudents({ school: { ref: "newWest" }, count: 5 });

it("opens a new school and admits five students in one replayable revision", () => {
  const district = unwrap(createDistrict({
    district: { sourcedId: "001" }, schools: [{ abbreviation: "E" }],
    defaults: {
      counts: { students: 0, parentsPerStudent: 0, admins: 0, teachers: 0 },
      emails: { student: "{sourcedId}@{schoolAbbreviation}.test" }
    },
    idFormats: {
      school: { kind: "template", template: "{schoolAbbreviation}-{sequence}" },
      student: { kind: "sequence", prefix: "p-", padding: 2 }
    }
  }));
  const scenario: Scenario = { ...dates, operations: [school, students] };
  const preview = unwrap(district.preview(scenario));
  expect(preview.summary).toMatchObject({
    "orgs.csv": { added: 1 }, "users.csv": { added: 5 }, "roles.csv": { added: 5 }
  });
  expect(preview.resolvedOperations).toMatchObject([{ sourcedId: "WA-1" }, { school: "WA-1" }]);
  expect(unwrap(district.preview({ ...dates, operations: preview.resolvedOperations })).snapshot).toEqual(preview.snapshot);
  const saved = unwrap(district.commit(JSON.parse(JSON.stringify(preview))));
  const reopened = unwrap(openDistrict(JSON.parse(JSON.stringify(saved))));
  expect(reopened.current.revision).toBe(1);
  const csv = createOneRoster({ version: "1.2" });
  const files = unwrap(csv.parse(unwrap(csv.write(reopened.current.roster, "zip")))).files;
  expect(files["orgs.csv"]!.rows.at(-1)).toMatchObject({ sourcedId: "WA-1", name: "West Annex", parentSourcedId: "001" });
  for (const [i, sourcedId] of ["p-01", "p-02", "p-03", "p-04", "p-05"].entries()) {
    expect(files["users.csv"]!.rows[i]).toMatchObject({ sourcedId, email: sourcedId + "@wa.test", primaryOrgSourcedId: "WA-1" });
    expect(files["roles.csv"]!.rows[i]).toMatchObject({
      userSourcedId: sourcedId, orgSourcedId: "WA-1", role: "student", beginDate: dates.effectiveDate
    });
  }
});

const calendar = {
  kind: "create-school-year", ref: "next", title: "Next", startDate: "2026-08-01", endDate: "2027-06-30",
  terms: [{ ref: "fall", title: "Autumn", startDate: "2026-09-01", endDate: "2026-12-01" }]
} as const;

it("rejects unknown, forward, repeated and wrong-kind references without retaining names or consuming IDs", () => {
  const district = unwrap(createDistrict({ schools: [{ sourcedId: "east" }] }));
  const before = district.current;
  for (const [operations, operationIndex, code] of [
    [[students], 0, "unknown_reference"],
    [[students, school], 0, "unknown_reference"],
    [[school, school], 1, "duplicate_reference"],
    [[school, { ...calendar, ref: school.ref }], 1, "duplicate_reference"],
    [[calendar, generateStudents({ school: { ref: "fall" }, count: 1 })], 1, "wrong_reference_kind"]
  ] as const) {
    expect(district.apply({ ...dates, operations })).toMatchObject({
      valid: false, diagnostics: [expect.objectContaining({ operationIndex, code })]
    });
    expect(district.current).toBe(before);
  }
  const saved = unwrap(district.apply({ ...dates, operations: [school] }));
  expect(saved.settings.schools.at(-1)?.sourcedId).toBe("school-1");
  expect(district.preview({ ...dates, operations: [students] })).toMatchObject({ valid: false });
});

it("copies classes to named terms and transfers a student to a newly named school", () => {
  const district = unwrap(createDistrict({ schools: [{ sourcedId: "east", counts: { students: 1 } }] }));
  const [source, term] = district.current.roster.files["academicSessions.csv"]!.rows;
  const preview = unwrap(district.preview({ ...dates, operations: [
    school, { kind: "school-transfer", userId: "student-1", sourceSchoolId: "east", destinationSchoolId: { ref: "newWest" } },
    calendar, {
      kind: "copy-class-schedule", sourceYearId: source!.sourcedId,
      destination: { kind: "created", yearId: { ref: "next" }, termMappings: [
        { sourceTermId: term!.sourcedId, destinationTerms: [{ ref: "fall" }] }
      ] }
    }
  ] }));
  const [yearId, termId] = preview.createdIds[2]!["academicSessions.csv"]!;
  expect(preview.resolvedOperations[1]).toMatchObject({ destinationSchoolId: "school-1" });
  expect(preview.resolvedOperations[3]).toMatchObject({
    destination: { kind: "saved", yearId, termMappings: [{ destinationTerms: [termId] }] }
  });
  expect(JSON.stringify(preview.snapshot.roster)).not.toContain('"ref"');
});
