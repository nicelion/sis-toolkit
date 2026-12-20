import { expect, expectTypeOf, it } from "vitest";
import { createOneRoster, type AuthoredFileSet, type RecordId } from "../src/index.js";

const binding = createOneRoster({ version: "1.2" });
const teacher = {
  sourcedId: "E",
  classSourcedId: "C",
  schoolSourcedId: "S",
  userSourcedId: "001",
  role: "teacher",
  primary: false,
  beginDate: "2023-09-04",
  endDate: "2024-01-26"
} as const;
const delta = { ...teacher, status: "active", dateLastModified: "2023-10-02T00:00:00.000Z" } as const;

it("exchanges dated Delta enrollments and resolves their external links against a receiver", () => {
  const written = binding.write({ files: { "enrollments.csv": { mode: "delta", rows: [delta] } } });
  if (!written.valid) throw Error(JSON.stringify(written.diagnostics));
  expect(written.data.find((entry) => entry.name === "enrollments.csv")?.content).toContain(
    "E,active,2023-10-02T00:00:00.000Z,C,S,001,teacher,false,2023-09-04,2024-01-26"
  );
  expect(binding.validate(written.data)).toMatchObject({
    valid: true,
    diagnostics: [
      { code: "unresolved_reference", field: "classSourcedId" },
      { code: "unresolved_reference", field: "schoolSourcedId" },
      { code: "unresolved_reference", field: "userSourcedId" }
    ]
  });
  const receiver = createOneRoster({
    version: "1.2",
    receiverSnapshot: {
      files: {
        "classes.csv": { rows: [{ sourcedId: "C" }] },
        "orgs.csv": { rows: [{ sourcedId: "S" }] },
        "users.csv": { rows: [{ sourcedId: "001" }] }
      }
    }
  });
  const parsed = receiver.parse(written.data);
  if (!parsed.valid) throw Error(JSON.stringify(parsed.diagnostics));
  expect(parsed.diagnostics).toEqual([]);
  const row = parsed.data.files["enrollments.csv"]!.rows[0]!;
  expect(row).toMatchObject(delta);
  expectTypeOf(row.classSourcedId).toEqualTypeOf<RecordId<"classes">>();
  expectTypeOf(row.schoolSourcedId).toEqualTypeOf<RecordId<"orgs">>();
  expectTypeOf(row.userSourcedId).toEqualTypeOf<RecordId<"users">>();
});

it("requires positive enrollment periods and reserves primary for teachers", () => {
  const result = binding.validate({
    files: {
      "enrollments.csv": { mode: "delta", rows: [{ ...delta, role: "student", beginDate: delta.endDate }] }
    }
  });
  expect(result.valid).toBe(false);
  expect(result.diagnostics).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ field: "primary", record: 2 }),
      expect.objectContaining({ field: "endDate", record: 2 })
    ])
  );
});

const files = {
  "enrollments.csv": { mode: "bulk", rows: [teacher] },
  "classes.csv": {
    mode: "bulk",
    rows: [
      {
        sourcedId: "C",
        title: "Math",
        courseSourcedId: "M",
        classType: "scheduled",
        schoolSourcedId: "S",
        termSourcedIds: ["T"]
      }
    ]
  },
  "academicSessions.csv": {
    mode: "bulk",
    rows: [
      {
        sourcedId: "T",
        title: "Fall",
        type: "semester",
        startDate: teacher.beginDate,
        endDate: teacher.endDate,
        schoolYear: "2024"
      }
    ]
  },
  "courses.csv": { mode: "bulk", rows: [{ sourcedId: "M", title: "Math", orgSourcedId: "S" }] },
  "orgs.csv": { mode: "bulk", rows: [{ sourcedId: "S", type: "school", name: "North" }] },
  "users.csv": {
    mode: "bulk",
    rows: [{ sourcedId: "001", enabledUser: true, username: "sam", givenName: "Sam", familyName: "Lee" }]
  },
  "roles.csv": {
    mode: "bulk",
    rows: [{ sourcedId: "R", userSourcedId: "001", orgSourcedId: "S", roleType: "primary", role: "teacher" }]
  }
} satisfies AuthoredFileSet["files"];

it("exchanges Bulk enrollments within class terms and flags dates outside them", () => {
  const written = binding.write({ files });
  if (!written.valid) throw Error(JSON.stringify(written.diagnostics));
  expect(binding.parse(written.data)).toMatchObject({ valid: true, data: { files } });
  const outside = binding.write({
    files: {
      ...files,
      "enrollments.csv": {
        mode: "bulk",
        rows: [
          {
            ...teacher,
            beginDate: "2023-09-03",
            endDate: "2024-01-27"
          }
        ]
      }
    }
  });
  expect(outside).toMatchObject({
    valid: false,
    diagnostics: [
      { file: "enrollments.csv", field: "beginDate" },
      { file: "enrollments.csv", field: "endDate" }
    ]
  });
});

it("allows a primary teacher handoff at the exclusive end date but rejects overlap", () => {
  const first = { ...delta, primary: true, endDate: "2023-11-01" };
  const second = { ...delta, sourcedId: "E2", userSourcedId: "002", primary: true };
  const check = (beginDate: string) =>
    binding.validate({
      files: {
        "enrollments.csv": {
          mode: "delta",
          rows: [
            first,
            { ...second, beginDate },
            { ...delta, sourcedId: "E3", userSourcedId: "003", primary: true, status: "tobedeleted" }
          ]
        }
      }
    });
  expect(check("2023-11-01").valid).toBe(true);
  expect(check("2023-10-31").diagnostics).toContainEqual(
    expect.objectContaining({
      code: "duplicate_primary",
      field: "primary",
      record: 3
    })
  );
});

it("requires school references to identify schools even for extended roles", () => {
  const result = binding.validate({
    files: {
      ...files,
      "orgs.csv": {
        mode: "bulk",
        rows: [...files["orgs.csv"].rows, { sourcedId: "D", name: "District", type: "district" }]
      },
      "enrollments.csv": {
        mode: "bulk",
        rows: [{ ...teacher, role: "ext:mentor", primary: undefined, schoolSourcedId: "D" }]
      }
    }
  });
  expect(result.diagnostics).toMatchObject([
    { file: "enrollments.csv", field: "schoolSourcedId", code: "invalid_reference_type" }
  ]);
});
