import { expect, expectTypeOf, it } from "vitest";
import { createOneRoster, type RecordId } from "../src/index.js";

const api = createOneRoster({ version: "1.2" });
const year = {
  sourcedId: "01",
  title: "2023–24",
  type: "schoolYear",
  startDate: "2023-09-01",
  endDate: "2024-06-01",
  schoolYear: "2024"
} as const;

it("writes the published session columns and preserves extended terms and parent IDs", () => {
  const result = api.write({
    files: {
      "academicSessions.csv": {
        mode: "bulk",
        rows: [
          year,
          {
            ...year,
            sourcedId: "02",
            type: "ext:quarter",
            parentSourcedId: "01",
            startDate: "2024-02-29"
          }
        ]
      }
    }
  });
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  expect(result.data[1]?.content).toContain(
    "sourcedId,status,dateLastModified,title,type,startDate,endDate,parentSourcedId,schoolYear"
  );
  const parsed = api.parse(result.data);
  if (!parsed.valid) throw Error(JSON.stringify(parsed.diagnostics));
  const term = parsed.data.files["academicSessions.csv"]!.rows[1]!;
  expect(term).toMatchObject({
    type: "ext:quarter",
    startDate: "2024-02-29",
    parentSourcedId: "01",
    schoolYear: "2024"
  });
  expectTypeOf(term.parentSourcedId).toEqualTypeOf<RecordId<"academicSessions"> | undefined>();
});

it.each([
  ["startDate", "2023-02-29"],
  ["endDate", "2023-09-01"],
  ["schoolYear", "24"],
  ["type", "ext:"],
  ["parentSourcedId", "missing"]
])("checks %s in academic sessions", (field, value) => {
  const result = api.validate({
    files: {
      "academicSessions.csv": {
        mode: "bulk",
        rows: [{ ...year, [field]: value }]
      }
    }
  });
  expect(result.diagnostics).toContainEqual(expect.objectContaining({ severity: "error", field, record: 2 }));
});

const course = {
  sourcedId: "03",
  title: "History",
  orgSourcedId: "04",
  courseCode: "007"
};
const section = {
  sourcedId: "05",
  title: "History A",
  grades: ["09", "10"],
  courseSourcedId: "03",
  classType: "ext:lab" as const,
  schoolSourcedId: "04",
  termSourcedIds: ["02", "06"],
  subjects: ["History", "Social Studies"],
  subjectCodes: ["01", "02"],
  periods: ["1", "3"]
};
const delta = {
  status: "active",
  dateLastModified: "2024-03-01T00:00:00.000Z"
} as const;
const school = { sourcedId: "04", name: "East", type: "school" } as const;

it.each(["bulk", "delta"] as const)(
  "exchanges %s classes with ordered lists and mixed file modes",
  (mode) => {
    const change = mode === "bulk" ? {} : delta;
    const input = {
      files: {
        "orgs.csv": { mode: "bulk" as const, rows: [school] },
        "academicSessions.csv": {
          mode,
          rows: ["02", "06"].map((sourcedId) => ({
            ...year,
            ...change,
            sourcedId,
            type: "semester" as const
          }))
        },
        "courses.csv":
          mode === "bulk"
            ? { mode: "delta" as const, rows: [{ ...course, ...delta }] }
            : { mode: "bulk" as const, rows: [course] },
        "classes.csv": { mode, rows: [{ ...section, ...change }] }
      }
    };
    expect(api.validate(input).diagnostics).toEqual([]);
    const result = api.write(input);
    if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
    const csv = result.data.find((file) => file.name === "classes.csv")!.content;
    expect(csv).toContain('04,"02,06","History,Social Studies","01,02","1,3"');
    const parsed = api.parse(result.data);
    if (!parsed.valid) throw Error(JSON.stringify(parsed.diagnostics));
    const files = parsed.data.files;
    expect(files).toMatchObject(input.files);
    const subject = files["courses.csv"]!.rows[0]!;
    expect(subject.schoolYearSourcedId).toBeUndefined();
    expect(subject.grades).toEqual([]);
    const row = files["classes.csv"]!.rows[0]!;
    expectTypeOf(row.courseSourcedId).toEqualTypeOf<RecordId<"courses">>();
    expectTypeOf(row.sourcedId).toEqualTypeOf<RecordId<"classes">>();
    expectTypeOf(row.termSourcedIds).toEqualTypeOf<RecordId<"academicSessions">[]>();
    expectTypeOf(row.schoolSourcedId).toEqualTypeOf<RecordId<"orgs">>();
    expect(api.write(parsed.data)).toEqual(result);
  }
);

it("rejects unpaired subjects and list items that cannot round-trip", () => {
  const result = api.write({
    files: {
      "courses.csv": {
        mode: "delta",
        rows: [{ ...course, ...delta, subjects: ["Music"] }]
      },
      "classes.csv": {
        mode: "delta",
        rows: [
          { ...section, ...delta, subjects: ["History"] },
          {
            ...section,
            ...delta,
            sourcedId: "07",
            periods: ["1,2"],
            termSourcedIds: []
          }
        ]
      }
    }
  });
  expect(
    result.diagnostics.filter((d) => d.severity === "error").map((d) => [d.file, d.record, d.field])
  ).toEqual(
    expect.arrayContaining([
      ["courses.csv", 2, "subjectCodes"],
      ["classes.csv", 2, "subjectCodes"],
      ["classes.csv", 3, "periods"],
      ["classes.csv", 3, "termSourcedIds"]
    ])
  );
});

it("checks each term, the teaching school and the optional course year regardless of file order", () => {
  const result = api.validate({
    files: {
      "classes.csv": { mode: "bulk", rows: [section] },
      "courses.csv": {
        mode: "bulk",
        rows: [{ ...course, schoolYearSourcedId: "02" }]
      },
      "orgs.csv": { mode: "bulk", rows: [{ ...school, type: "district" }] },
      "academicSessions.csv": {
        mode: "bulk",
        rows: [{ ...year, sourcedId: "02", type: "term" }]
      }
    }
  });
  expect(
    result.diagnostics
      .filter((d) => d.severity === "error")
      .map((d) => d.field)
      .sort()
  ).toEqual(["schoolSourcedId", "schoolYearSourcedId", "termSourcedIds"]);
});
