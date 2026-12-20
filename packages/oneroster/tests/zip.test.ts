import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { zipSync, strToU8 } from "fflate";
import { createOneRoster } from "../src/index.js";
import { createOneRoster as createBrowser } from "../src/browser.js";

const options = { version: "1.2" } as const;
const node = createOneRoster(options);
const browser = createBrowser(options);
const district = {
  files: {
    "orgs.csv": {
      mode: "bulk",
      rows: [{ sourcedId: "001", name: "École", type: "district" }]
    }
  }
} as const;

const written = node.write(district);
if (!written.valid) throw new Error("Expected valid organization CSVs");
const entries = written.data.map(({ name, content }) => ({ name, content: strToU8("\ufeff" + content) }));
const archive = zipSync(Object.fromEntries(entries.map(({ name, content }) => [name, content])));

for (const [runtime, api] of Object.entries({ node, browser })) {
  it(`reads BOM-prefixed ZIP entries like loose CSVs in ${runtime}`, () => {
    const expected = node.parse(entries);
    expect(expected).toMatchObject({ valid: true, data: { files: district.files } });
    expect(api.parse(archive)).toEqual(expected);
    expect(api.validate(archive.buffer)).toEqual(node.validate(entries));
  });
}

it("warns once per reordered file on a browser upload and rewrites a strict ZIP", async () => {
  const reversed = written.data[0]!.content.trimEnd().split("\r\n")
    .map(line => line.split(",").reverse().join(",")).join("\r\n");
  const bytes = zipSync({
    "manifest.csv": strToU8(reversed),
    "orgs.csv": strToU8("name,sourcedId,status,dateLastModified,type,identifier,parentSourcedId\nÉcole,001,,,district,,")
  });
  const upload = new Blob([new Uint8Array(bytes)]);
  const flexible = createBrowser({ ...options, allowUnorderedHeaders: true });
  expect(node.validate(bytes).valid).toBe(false);
  const parsed = await flexible.parse(upload);
  if (!parsed.valid) throw Error(JSON.stringify(parsed.diagnostics));
  expect(parsed.diagnostics).toMatchObject([
    { file: "manifest.csv", code: "unordered_headers", record: 1, severity: "warning" },
    { file: "orgs.csv", code: "unordered_headers", record: 1, severity: "warning" }
  ]);
  expect((await flexible.validate(upload)).diagnostics).toEqual(parsed.diagnostics);
  const output = flexible.write(parsed.data, "zip");
  if (!output.valid) throw Error("Expected ZIP output");
  expect(node.parse(output.data)).toEqual(node.parse(archive));
});

it("combines all three header options on ZIP uploads and drops ignored cells on export", async () => {
  const control = written.data[0]!.content.trimEnd().split("\r\n")
    .map((line, index) => line + (index === 0 ? ",vendor" : ",extra")).join("\r\n");
  const bytes = zipSync({
    "manifest.csv": strToU8(control),
    "orgs.csv": strToU8("name,identifer,sourcedId,status,dateLastModified,type,parentSourcedId\nÉcole,X,001,,,district,")
  });
  const input = new Blob([new Uint8Array(bytes)]);
  const config = { ...options, allowUnorderedHeaders: true, ignoreUnknownHeaders: true, allowMissingOptionalHeaders: true };
  const reader = createBrowser(config);
  const parsed = await reader.parse(input);
  if (!parsed.valid) throw Error(JSON.stringify(parsed.diagnostics));
  expect(parsed.diagnostics).toHaveLength(4);
  expect(parsed.diagnostics).toEqual(expect.arrayContaining([
    expect.objectContaining({ file: "manifest.csv", code: "unknown_header_ignored", field: "vendor" }),
    expect.objectContaining({ file: "orgs.csv", code: "unknown_header_ignored", field: "identifer" }),
    expect.objectContaining({ file: "orgs.csv", code: "missing_optional_header", field: "identifier" }),
    expect.objectContaining({ file: "orgs.csv", code: "unordered_headers" })
  ]));
  expect(await reader.validate(input)).toEqual(createOneRoster(config).validate(bytes));
  const output = reader.write(parsed.data, "zip");
  if (!output.valid) throw Error("Expected ZIP output");
  expect(node.parse(output.data)).toEqual(node.parse(archive));
});

it("only emits ZIP bytes for validated records, readable in either runtime", () => {
  for (const writer of [node, browser]) {
    const result = writer.write(district, "zip");
    if (!result.valid) throw new Error("Expected a ZIP");
    expect(result.data).toBeInstanceOf(Uint8Array);
    expect(browser.parse(result.data)).toEqual(node.parse(entries));
    expect(node.parse(result.data)).toEqual(node.parse(entries));
    const empty = { files: { "orgs.csv": { mode: "bulk", rows: [] } } } as const;
    expect(writer.write(empty, "zip")).toEqual(writer.validate(empty));
  }
});

it("reads browser File uploads and reports an unreadable ZIP without returning data", async () => {
  const upload = new File([new Uint8Array(archive)], "roster.zip");
  expect(await browser.parse(upload)).toEqual(node.parse(entries));
  expect(await browser.validate(upload)).toEqual(node.validate(entries));
  const broken = new Blob(["invalid"]);
  const result = await browser.parse(broken);
  expect(result).toMatchObject({ valid: false, diagnostics: [{ code: "invalid_zip" }] });
  expect(result).toEqual(node.validate(strToU8("invalid")));
});

it("reports original ZIP names and rejects duplicates before they overwrite the first CSV", () => {
  const files = [
    { name: "manifest.csv", content: strToU8(written.data[0]!.content.replace("orgs,bulk", "orgs,absent")) },
    entries[1]!,
    { name: "copy.csv", content: strToU8("invalid") },
    { name: "dir/other.csv", content: strToU8("") },
    { name: "unknown.csv", content: strToU8("") }
  ];
  // ZIP builders key by name. Rename the copy in both headers after compression.
  const bytes = Buffer.from(zipSync(Object.fromEntries(files.map(({ name, content }) => [name, content]))));
  const duplicate = Buffer.from(bytes.toString("latin1").replaceAll("copy.csv", "orgs.csv"), "latin1");
  files[2]!.name = "orgs.csv";
  for (const api of [node, browser]) {
    const result = api.parse(duplicate);
    expect(result).toEqual(api.validate(files));
    expect(result).toMatchObject({
      valid: false,
      diagnostics: [
        { code: "duplicate_file", file: "orgs.csv" },
        { code: "nested_file", file: "dir/other.csv" },
        { code: "unknown_file", file: "unknown.csv" },
        { code: "undeclared_file", file: "orgs.csv" }
      ]
    });
  }
});

it("checks ZIP paths and extracted directories like in-memory uploads", () => {
  const dir = mkdtempSync(join(tmpdir(), "oneroster-"));
  try {
    const path = join(dir, "district.zip");
    writeFileSync(path, archive);
    expect(node.parse(path)).toEqual(node.parse(entries));
    expect(node.validate(path)).toEqual(node.validate(entries));
    rmSync(path);
    expect(node.parse(path)).toMatchObject({ valid: false, diagnostics: [{ code: "read_error" }] });
    for (const { name, content } of entries) writeFileSync(join(dir, name), content);
    expect(node.parse(dir)).toEqual(node.parse(entries));
    const invalid = [{ name: "orgs.csv", content: Uint8Array.of(255) }, entries[0]!];
    writeFileSync(join(dir, "orgs.csv"), Uint8Array.of(255));
    expect(node.validate(dir)).toEqual(browser.validate(invalid));
    const zip = zipSync(Object.fromEntries(invalid.map(({ name, content }) => [name, content])));
    writeFileSync(path, zip);
    expect(node.parse(path)).toEqual(browser.parse(invalid));
    rmSync(path);
    mkdirSync(join(dir, "folder"));
    writeFileSync(join(dir, "folder", "orgs.csv"), archive);
    expect(node.parse(dir).diagnostics).toContainEqual(
      expect.objectContaining({ code: "nested_file", file: "folder/orgs.csv" })
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
