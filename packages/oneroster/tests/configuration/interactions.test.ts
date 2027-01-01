import assert from "node:assert/strict";
import { expect, it } from "vitest";
import { createOneRoster, type DataFilename } from "../../src/index.js";
import { referenceCases } from "../official-fixtures.js";
import { options } from "./options.js";
import { variant } from "./samples.js";

const strict = createOneRoster({ version: "1.2" });
const cases = new Map((await referenceCases()).map(c => [c.id, c]));

// These official failures isolate a single invalid optional field or reference.
const failures: [string, DataFilename, string, string][] = [
  ["IOb203", "categories.csv", "weight", "invalid_field"],
  ["IOb219", "results.csv", "score", "invalid_field"],
  ["IOb224", "results.csv", "late", "invalid_field"],
  ["IOb513", "resultLearningObjectiveIds.csv", "score", "invalid_field"],
  ["ICd304", "resources.csv", "roles", "invalid_field"],
  ["ICd305", "resources.csv", "importance", "invalid_field"],
  ["IRb206", "academicSessions.csv", "parentSourcedId", "missing_reference"],
  ["IRb214", "classes.csv", "subjectCodes", "invalid_field"],
  ["IRb220", "courses.csv", "subjectCodes", "invalid_field"],
  ["IRb224", "demographics.csv", "birthDate", "invalid_field"],
  ["IRb225", "demographics.csv", "sex", "invalid_field"],
  ["IRb239", "enrollments.csv", "primary", "invalid_field"],
  ["IRb240", "enrollments.csv", "beginDate", "invalid_field"],
  ["IRb241", "enrollments.csv", "endDate", "invalid_field"],
  ["IRb245", "users.csv", "userIds", "invalid_field"],
  ["IRb246", "users.csv", "agentSourcedIds", "missing_reference"],
  ["IRb247", "users.csv", "primaryOrgSourcedId", "missing_reference"],
  ["IRb251", "orgs.csv", "parentSourcedId", "missing_reference"],
  ["IRb255", "roles.csv", "userProfileSourcedId", "missing_reference"],
  ["IRd257", "roles.csv", "beginDate", "invalid_field"],
  ["IRd258", "roles.csv", "endDate", "invalid_field"]
];

it.each(failures)("%s skips only the configured %s field %s", (id, file, field, code) => {
  const sample = cases.get(id)!;
  expect(sample.valid).toBe(false);
  const api = createOneRoster({
    version: "1.2", requiredFiles: [file],
    validationRules: { [file]: { parseHeaders: { [field]: false } } }
  });
  for (const input of [sample.zip, sample.csv]) {
    expect(strict.validate(input).diagnostics.filter(d => d.severity === "error")).toMatchObject([{ file, field, code }]);
    const result = api.parse(input);
    assert.ok(result.valid, JSON.stringify(result.diagnostics));
    expect(result.diagnostics).toContainEqual(expect.objectContaining({ code: "header_skipped", field, file }));
    for (const row of result.data.files[file]!.rows) expect(row).not.toHaveProperty(field);
  }
});

it("keeps missing references in a different file with the same field name", () => {
  const api = createOneRoster({
    version: "1.2", validationRules: { "orgs.csv": { parseHeaders: { parentSourcedId: false } } }
  });
  expect(api.validate(cases.get("IRb206")!.zip).diagnostics).toContainEqual(expect.objectContaining({
    file: "academicSessions.csv", field: "parentSourcedId", code: "missing_reference", severity: "error"
  }));
});

// Original missing-header cases retain extra cells. Edit both header and rows
// in a separate copy to test when each combination actually permits import.
for (const id of ["VRb003", "VRd003"]) {
  const { zip } = cases.get(id)!;
  const original = strict.parse(zip, { includeCsv: true });
  assert.ok(original.valid);
  const orgs = original.data.csv!.find(f => f.name === "orgs.csv")!;
  for (const shape of options) {
    const input = variant(zip, orgs, (cells, row) => {
      if (shape.allowUnorderedHeaders) [cells[3], cells[4]] = [cells[4]!, cells[3]!];
      if (shape.allowMissingOptionalHeaders) cells.splice(orgs.headers.indexOf("identifier"), 1);
      if (shape.ignoreUnknownHeaders) cells.unshift(row ? "extra" : "vendor");
      return cells;
    });
    it(`${id} derived columns ${JSON.stringify(shape)} require exactly the relevant options`, () => {
      for (const config of options) {
        const result = createOneRoster({ version: "1.2", ...config }).parse(input);
        const expected = (!shape.allowUnorderedHeaders || config.allowUnorderedHeaders) &&
          (!shape.allowMissingOptionalHeaders || config.allowMissingOptionalHeaders) &&
          (!shape.ignoreUnknownHeaders || config.ignoreUnknownHeaders);
        expect(result.valid, JSON.stringify(config)).toBe(expected);
        if (result.valid) {
          expect(result.data.files).toEqual(original.data.files);
          expect(result.diagnostics.map(d => d.code).sort()).toEqual([
            ...(shape.allowMissingOptionalHeaders ? ["missing_optional_header"] : []),
            ...(shape.allowUnorderedHeaders ? ["unordered_headers"] : []),
            ...(shape.ignoreUnknownHeaders ? ["unknown_header_ignored"] : [])
          ].sort());
        } else {
          expect(result.diagnostics).toContainEqual(expect.objectContaining({ file: "orgs.csv", code: "invalid_header" }));
        }
      }
    });
  }
}

it("applies file-specific rules alongside all three global options without shifting retained cells", () => {
  const { zip } = cases.get("VRb004")!;
  const original = strict.parse(zip, { includeCsv: true });
  assert.ok(original.valid);
  const users = original.data.csv!.find(f => f.name === "users.csv")!;
  const input = variant(zip, users, (cells, row) => {
    const given = users.headers.indexOf("givenName");
    const family = users.headers.indexOf("familyName");
    [cells[given], cells[family]] = [cells[family]!, cells[given]!];
    if (row) cells[users.headers.indexOf("userIds")] = "invalid list";
    cells.splice(users.headers.indexOf("phone"), 1);
    return [row ? "extra" : "vendor", ...cells];
  });
  const config = {
    version: "1.2", requiredFiles: ["users.csv", "orgs.csv"],
    allowMissingOptionalHeaders: true, allowUnorderedHeaders: true, ignoreUnknownHeaders: true
  } as const;
  const api = createOneRoster({ ...config, validationRules: {
    "users.csv": { requiredHeaders: { email: true }, parseHeaders: { userIds: false } },
    "orgs.csv": { parseHeaders: { identifier: false } }
  } });
  const result = api.parse(input);
  assert.ok(result.valid, JSON.stringify(result.diagnostics));
  const user = result.data.files["users.csv"]!.rows[0]!;
  expect(user).toMatchObject({ givenName: "Bruce", familyName: "Wayne" });
  expect(user).not.toHaveProperty("userIds");
  expect(result.data.files["orgs.csv"]!.rows[0]).not.toHaveProperty("identifier");
  expect(result.diagnostics.map(d => d.code).sort()).toEqual([
    "header_skipped", "header_skipped", "missing_optional_header", "unknown_header_ignored", "unordered_headers"
  ]);
  const required = createOneRoster({ ...config, validationRules: {
    "users.csv": { requiredHeaders: { phone: true }, parseHeaders: { userIds: false } }
  } });
  expect(required.validate(input).diagnostics).toContainEqual(expect.objectContaining({
    file: "users.csv", code: "invalid_header", severity: "error"
  }));
});
