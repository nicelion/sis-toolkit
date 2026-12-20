import { expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";
import { createOneRoster, type ValidationRules } from "../src/index.js";
import { createOneRoster as browser } from "../src/browser.js";

const strict = createOneRoster({ version: "1.2" });
const baseline = strict.write({ files: {
  "orgs.csv": { mode: "bulk", rows: [{ sourcedId: "D", name: "District", type: "district" }] }
} });
if (!baseline.valid) throw Error("Invalid test fixture");
const manifest = baseline.data[0]!;
const header = "sourcedId,status,dateLastModified,name,type";
function upload(columns = "", cells = "") {
  return [manifest, { name: "orgs.csv", content: header + columns + "\nD,,,District,district" + cells }];
}

it("requires headers independently of values and overrides the global missing-header option", () => {
  const api = createOneRoster({
    version: "1.2",
    allowMissingOptionalHeaders: true,
    validationRules: { "orgs.csv": { requiredHeaders: { identifier: true } } }
  });
  expect(api.validate(upload())).toMatchObject({ valid: false, diagnostics: [{ code: "invalid_header" }] });
  expect(api.validate(upload(",identifier", ","))).toMatchObject({
    valid: true, diagnostics: [{ code: "missing_optional_header", field: "parentSourcedId" }]
  });
});

it("relaxes only the named header and still validates supplied values and references", () => {
  const api = createOneRoster({
    version: "1.2",
    requiredFiles: ["orgs.csv"],
    validationRules: { "orgs.csv": {
      requiredHeaders: { parentSourcedId: false }, parseHeaders: { parentSourcedId: true }
    } }
  });
  expect(api.validate(upload()).valid).toBe(false);
  expect(api.validate(upload(",identifier", ",A")).valid).toBe(true);
  expect(api.validate(upload(",identifier,parentSourcedId", ",A,unknown"))).toMatchObject({
    valid: false, diagnostics: [{ code: "missing_reference" }]
  });
  expect(api.validate({ files: {} })).toMatchObject({ valid: false, diagnostics: [{ code: "required_file" }] });
});

it("skips only explicit false values while keeping header, CSV structure and preview checks", async () => {
  const config = {
    version: "1.2", validationRules: { "orgs.csv": { parseHeaders: { parentSourcedId: false } } }
  } as const;
  const api = createOneRoster(config);
  expect(api.validate(upload(",identifier", ",A")).valid).toBe(false);
  const columns = ",identifier,parentSourcedId";
  expect(api.validate(upload(columns, ",A")).diagnostics).toContainEqual(expect.objectContaining({ code: "invalid_width" }));
  expect(api.validate(upload(columns, ',A,"bad')).diagnostics).toContainEqual(expect.objectContaining({ code: "invalid_quote" }));
  const input = upload(columns, ",A,bad id\nS,,,School,school,B,missing");
  expect(strict.validate(input).valid).toBe(false);
  const bytes = zipSync(Object.fromEntries(input.map(({ name, content }) => [name, strToU8(content)])));
  const result = await browser(config).parse(new Blob([new Uint8Array(bytes)]), { includeCsv: true });
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  expect(result.diagnostics).toMatchObject([
    { code: "header_skipped", field: "parentSourcedId", severity: "warning", record: 1, file: "orgs.csv" }
  ]);
  expect(api.validate(input)).toMatchObject({ valid: true, diagnostics: result.diagnostics });
  expect(result.data.csv?.[1]?.rows[0]?.at(-1)).toBe("bad id");
  const row = result.data.files["orgs.csv"]!.rows[0]!;
  expect(row.identifier).toBe("A");
  expect(row).not.toHaveProperty("parentSourcedId");
  const output = api.write(result.data);
  if (!output.valid) throw Error("Expected valid output");
  expect(output.data[1]?.content).toContain("District,district,A,\r\n");
  expect(strict.validate(output.data).valid).toBe(true);
});

it("omits defaulted lists even when absent, and skips only dependent checks", () => {
  const api = createOneRoster({ version: "1.2", allowMissingOptionalHeaders: true,
    validationRules: { "courses.csv": {
      requiredHeaders: { grades: false }, parseHeaders: { subjectCodes: false, grades: false }
    } }
  });
  const input = [
    { ...manifest, content: manifest.content.replace("courses,absent", "courses,bulk") },
    baseline.data[1]!,
    { name: "courses.csv", content: "sourcedId,status,dateLastModified,title,orgSourcedId,subjects,subjectCodes\nC,,,Math,D,Math," }
  ];
  const result = api.parse(input);
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  const row = result.data.files["courses.csv"]!.rows[0]!;
  expect(row.subjects).toEqual(["Math"]);
  expect(row).not.toHaveProperty("grades");
  expect(row).not.toHaveProperty("subjectCodes");
  expect(api.write(result.data).valid).toBe(false);
});

it.each([
  { "users.csv": { requiredHeaders: { givenName: false } } },
  { "orgs.csv": { parseHeaders: { sourcedId: false } } },
  { "orgs.csv": { requiredHeaders: { status: false } } },
  { "orgs.csv": { parseHeaders: { dateLastModified: false } } },
  { "classes.csv": { parseHeaders: { termSourcedIds: false } } },
  { "orgs.csv": { parseHeaders: { email: false } } },
  { "manifest.csv": {} },
  { "users.csv": { parseHeaders: { phone: 0 } } },
  { "users.csv": { parseHeader: {} } }
])("rejects invalid configuration at construction %#", rules => {
  expect(() => createOneRoster({ version: "1.2", validationRules: rules as ValidationRules })).toThrow();
});
