import { expect, expectTypeOf, it } from "vitest";
import { createOneRoster, type RecordId } from "../src/index.js";

const api = createOneRoster({ version: "1.2" });
const category = { sourcedId: "cat", title: "Labs", weight: 0 };
const item = {
  sourcedId: "lab",
  title: "Water",
  assignDate: "2024-02-29",
  dueDate: "2024-03-04",
  classSourcedId: "section",
  categorySourcedId: "cat",
  academicSessionSourcedId: "spring",
  schoolSourcedId: "school",
  resultValueMin: 0,
  resultValueMax: 9.5
};
const result = {
  sourcedId: "001",
  lineItemSourcedId: "lab",
  studentSourcedId: "007",
  scoreStatus: "fully graded",
  score: 9.5,
  scoreDate: "2024-03-05",
  textScore: "A",
  classSourcedId: "section",
  inProgress: false,
  incomplete: false,
  late: true,
  missing: false,
  "metadata.note": "reviewed"
} as const;
const delta = { status: "active", dateLastModified: "2024-03-05T01:00:00.000Z" } as const;

it("exchanges typed gradebook changes with scores, flags and extensions", () => {
  const input = {
    files: {
      "categories.csv": { mode: "delta", rows: [{ ...category, ...delta }] },
      "lineItems.csv": { mode: "delta", rows: [{ ...item, ...delta }] },
      "results.csv": {
        mode: "delta",
        rows: [
          { ...result, ...delta },
          { ...result, ...delta, sourcedId: "002", scoreStatus: "ext:pending", score: undefined }
        ]
      }
    }
  } as const;
  const written = api.write(input);
  if (!written.valid) throw Error(JSON.stringify(written.diagnostics));
  expect(written.data.find((file) => file.name === "results.csv")?.content).toContain(
    "lab,007,fully graded,9.5,2024-03-05,,A,section,false,false,true,false,reviewed"
  );
  const parsed = api.parse(written.data);
  if (!parsed.valid) throw Error(JSON.stringify(parsed.diagnostics));
  expect(parsed.data.files).toMatchObject(input.files);
  const score = parsed.data.files["results.csv"]!.rows[0]!;
  expectTypeOf(score.score).toEqualTypeOf<number | undefined>();
  expectTypeOf(score.studentSourcedId).toEqualTypeOf<RecordId<"users">>();
  expectTypeOf(score.lineItemSourcedId).toEqualTypeOf<RecordId<"lineItems">>();
  expect(api.write(parsed.data)).toEqual(written);
});

it("checks each inclusive bound independently when results precede their line items", () => {
  const check = api.validate({
    files: {
      "results.csv": {
        mode: "delta",
        rows: [
          { ...result, ...delta, score: -1 },
          { ...result, ...delta, sourcedId: "002", score: 0 },
          { ...result, ...delta, sourcedId: "003", score: 10, lineItemSourcedId: "quiz" }
        ]
      },
      "lineItems.csv": {
        mode: "delta",
        rows: [
          { ...item, ...delta, resultValueMax: undefined },
          { ...item, ...delta, sourcedId: "quiz", resultValueMin: undefined }
        ]
      }
    }
  });
  expect(
    check.diagnostics.filter((d) => d.severity === "error").map((d) => [d.file, d.record, d.field])
  ).toEqual([
    ["results.csv", 2, "score"],
    ["results.csv", 4, "score"]
  ]);
});

it("rejects inverted dates and bounds and invalid gradebook cells", () => {
  const check = api.write({
    files: {
      "categories.csv": { mode: "bulk", rows: [{ ...category, weight: 0.5 }] },
      "lineItems.csv": { mode: "bulk", rows: [{ ...item, resultValueMax: -1, dueDate: "2024-02-28" }] },
      "results.csv": {
        mode: "bulk",
        rows: [{ ...result, scoreDate: "2024-02-30", score: NaN, scoreStatus: "ext:" }]
      }
    }
  });
  expect(
    check.diagnostics
      .filter((d) => d.code === "invalid_field")
      .map((d) => d.field)
      .sort()
  ).toEqual(["dueDate", "resultValueMax", "score", "scoreDate", "scoreStatus", "weight"]);
});

function bulk(role: "teacher" | "student") {
  const mode = "bulk";
  return {
    files: {
      "results.csv": { mode, rows: [result] },
      "lineItems.csv": { mode, rows: [item] },
      "categories.csv": { mode, rows: [category] },
      "users.csv": {
        mode,
        rows: [
          { sourcedId: "007", enabledUser: true, username: "test", givenName: "Alex", familyName: "Lee" }
        ]
      },
      "roles.csv": {
        mode,
        rows: [{ sourcedId: "role", userSourcedId: "007", roleType: "primary", role, orgSourcedId: "school" }]
      },
      "orgs.csv": { mode, rows: [{ sourcedId: "school", name: "West", type: "school" }] },
      "academicSessions.csv": {
        mode,
        rows: [
          {
            sourcedId: "spring",
            title: "Spring",
            type: "semester",
            startDate: "2024-01-01",
            endDate: "2024-06-01",
            schoolYear: "2024"
          }
        ]
      },
      "courses.csv": { mode, rows: [{ sourcedId: "course", title: "Science", orgSourcedId: "school" }] },
      "classes.csv": {
        mode,
        rows: [
          {
            sourcedId: "section",
            title: "Science A",
            courseSourcedId: "course",
            classType: "scheduled",
            schoolSourcedId: "school",
            termSourcedIds: ["spring"] as string[]
          }
        ]
      }
    }
  } as const;
}

it("requires a student role for the bulk result's user", () => {
  const written = api.write(bulk("student"));
  if (!written.valid) throw Error(JSON.stringify(written.diagnostics));
  expect(api.parse(written.data).valid).toBe(true);
  expect(api.validate(bulk("teacher")).diagnostics).toContainEqual(
    expect.objectContaining({ file: "results.csv", record: 2, field: "studentSourcedId", severity: "error" })
  );
});

it("reports missing bulk links and checks the assignment school and result class", () => {
  const { files } = bulk("student");
  const check = api.validate({
    files: {
      ...files,
      "orgs.csv": {
        mode: "bulk",
        rows: [...files["orgs.csv"].rows, { sourcedId: "district", name: "West", type: "district" }]
      },
      "lineItems.csv": {
        mode: "bulk",
        rows: [
          {
            ...item,
            categorySourcedId: "missing",
            schoolSourcedId: "district",
            academicSessionSourcedId: "missing"
          }
        ]
      },
      "classes.csv": {
        mode: "bulk",
        rows: [...files["classes.csv"].rows, { ...files["classes.csv"].rows[0], sourcedId: "other" }]
      },
      "results.csv": { mode: "bulk", rows: [{ ...result, classSourcedId: "other" }] }
    }
  });
  expect(
    check.diagnostics
      .filter((d) => d.severity === "error")
      .map((d) => d.field)
      .sort()
  ).toEqual(["academicSessionSourcedId", "categorySourcedId", "classSourcedId", "schoolSourcedId"]);
});

const scale = {
  sourcedId: "scale",
  title: "Grades",
  type: "letters",
  orgSourcedId: "school",
  courseSourcedId: "course",
  classSourcedId: "section",
  scoreScaleValue: [
    { left: "A", right: "9-10" },
    { left: "00-08", right: "B" }
  ]
};
const objective = {
  source: "case",
  learningObjectiveId: "urn:uuid:f6e25e8a-6a93-11e8-98be-0242ac120003"
} as const;
const linked = {
  "scoreScales.csv": { mode: "bulk", rows: [scale] },
  "lineItemScoreScales.csv": {
    mode: "bulk",
    rows: [{ sourcedId: "ls", lineItemSourcedId: "lab", scoreScaleSourcedId: "scale" }]
  },
  "resultScoreScales.csv": {
    mode: "bulk",
    rows: [{ sourcedId: "rs", resultSourcedId: "001", scoreScaleSourcedId: "scale" }]
  },
  "lineItemLearningObjectiveIds.csv": {
    mode: "bulk",
    rows: [{ sourcedId: "lo", lineItemSourcedId: "lab", ...objective }]
  },
  "resultLearningObjectiveIds.csv": {
    mode: "bulk",
    rows: [{ sourcedId: "ro", resultSourcedId: "001", ...objective, score: 0.5, textScore: "Partial" }]
  }
} as const;

it("exchanges linked bulk gradebook mappings and objective mastery scores", () => {
  const written = api.write({ files: { ...bulk("student").files, ...linked } });
  if (!written.valid) throw Error(JSON.stringify(written.diagnostics));
  expect(written.data.find((file) => file.name === "scoreScales.csv")?.content).toContain(
    '"{A:9-10},{00-08:B}"'
  );
  const parsed = api.parse(written.data);
  if (!parsed.valid) throw Error(JSON.stringify(parsed.diagnostics));
  expect(parsed.data.files).toMatchObject(linked);
  expectTypeOf(parsed.data.files["resultScoreScales.csv"]!.rows[0]!.scoreScaleSourcedId).toEqualTypeOf<
    RecordId<"scoreScales">
  >();
  expect(api.write(parsed.data)).toEqual(written);
});

it("rejects malformed scale cells and mappings that cannot be represented", () => {
  const written = api.write({
    files: { "scoreScales.csv": { mode: "delta", rows: [{ ...scale, ...delta }] } }
  });
  if (!written.valid) throw Error(JSON.stringify(written.diagnostics));
  const malformed = written.data.map(({ name, content }) => ({
    name,
    content: content.replace("{A:9-10}", "{A:}")
  }));
  expect(api.parse(malformed).valid).toBe(false);
  const check = api.validate({
    files: {
      "scoreScales.csv": {
        mode: "delta",
        rows: [
          { ...scale, ...delta, scoreScaleValue: [] },
          { ...scale, ...delta, sourcedId: "bad", scoreScaleValue: [{ left: "A", right: "a:b" }] }
        ]
      }
    }
  });
  expect(check.diagnostics.filter((d) => d.field === "scoreScaleValue").map((d) => d.record)).toEqual([2, 3]);
});

it("requires UUIDs only for CASE objectives and resolves both types of parent", () => {
  const check = api.validate({
    files: {
      "resultLearningObjectiveIds.csv": {
        mode: "delta",
        rows: [
          { ...delta, sourcedId: "r", resultSourcedId: "001", source: "case", learningObjectiveId: "bad" },
          {
            ...delta,
            sourcedId: "s",
            resultSourcedId: "001",
            source: "unknown",
            learningObjectiveId: "local"
          }
        ]
      },
      "lineItemLearningObjectiveIds.csv": {
        mode: "bulk",
        rows: [
          { sourcedId: "i", lineItemSourcedId: "lab", source: "case", learningObjectiveId: "urn:uuid:bad" },
          {
            sourcedId: "j",
            lineItemSourcedId: "lab",
            source: "case",
            learningObjectiveId: objective.learningObjectiveId
          }
        ]
      }
    }
  });
  expect(check.diagnostics.map((d) => [d.record, d.field]).sort()).toEqual([
    [2, "learningObjectiveId"],
    [2, "learningObjectiveId"],
    [3, "lineItemSourcedId"],
    [3, "resultSourcedId"]
  ]);
});

it.each(["lineItemScoreScales.csv", "resultScoreScales.csv"] as const)(
  "checks text scores against either mapping side via %s",
  (name) => {
    const files = {
      ...bulk("student").files,
      "scoreScales.csv": linked["scoreScales.csv"],
      [name]: linked[name]
    };
    expect(
      api.validate({
        files: { ...files, "results.csv": { mode: "bulk", rows: [{ ...result, textScore: "B" }] } }
      }).valid
    ).toBe(true);
    const check = api.validate({
      files: { ...files, "results.csv": { mode: "bulk", rows: [{ ...result, textScore: "Unlisted" }] } }
    });
    expect(check.diagnostics).toContainEqual(
      expect.objectContaining({ file: "results.csv", field: "textScore", record: 2, severity: "error" })
    );
  }
);

it("accepts text scores within mapped ranges, including their boundaries", () => {
  const check = api.validate({
    files: {
      ...bulk("student").files,
      ...linked,
      "results.csv": {
        mode: "bulk",
        rows: ["9", "9.5", "10", "10.1"].map((textScore, index) => ({
          ...result,
          sourcedId: index === 0 ? "001" : String(index),
          score: undefined,
          textScore
        }))
      }
    }
  });
  expect(check.diagnostics.map((d) => [d.record, d.field])).toEqual([[5, "textScore"]]);
});

it("requires the UUID URN prefix for CASE objectives", () => {
  const result = api.validate({
    files: {
      "lineItemLearningObjectiveIds.csv": {
        mode: "delta",
        rows: [
          {
            ...delta,
            sourcedId: "i",
            lineItemSourcedId: "lab",
            source: "case",
            learningObjectiveId: "f6e25e8a-6a93-11e8-98be-0242ac120003"
          }
        ]
      }
    }
  });
  expect(result.diagnostics).toContainEqual(
    expect.objectContaining({ code: "invalid_field", field: "learningObjectiveId" })
  );
});
