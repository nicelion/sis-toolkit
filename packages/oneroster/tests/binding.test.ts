import { expect, expectTypeOf, it } from "vitest";
import { createOneRoster, type RecordId } from "../src/index.js";

const api = createOneRoster({ version: "1.2" });
const manifest = `propertyName,value
manifest.version,1.0
oneroster.version,1.2
file.academicSessions,absent
file.categories,absent
file.classes,absent
file.classResources,absent
file.courses,absent
file.courseResources,absent
file.demographics,absent
file.enrollments,absent
file.lineItemLearningObjectiveIds,absent
file.lineItems,absent
file.lineItemScoreScales,absent
file.orgs,bulk
file.resources,absent
file.resultLearningObjectiveIds,absent
file.results,absent
file.resultScoreScales,absent
file.roles,absent
file.scoreScales,absent
file.userProfiles,absent
file.userResources,absent
file.users,absent
source.systemName,Example
`;
const header = "sourcedId,status,dateLastModified,name,type,identifier,parentSourcedId";
const orgs = `${header},metadata.zone
001,,,District,district,,,
002,,,"École, Nord",ext:academy,009,001,A
`;
const upload = (content: string | Uint8Array = orgs, control = manifest) => [
  { name: "manifest.csv", content: control },
  { name: "orgs.csv", content }
];

it("reads a typed bulk file and preserves extensions, UTF-8 and identifier text", () => {
  const input = upload(new TextEncoder().encode("\ufeff" + orgs), "\ufeff" + manifest);
  const result = api.parse(input);
  expect(result.valid).toBe(true);
  if (!result.valid) throw Error("missing file set");
  expect(result.data.manifest["file.orgs"]).toBe("bulk");
  expect(result.data.manifest["source.systemName"]).toBe("Example");
  const file = result.data.files["orgs.csv"]!;
  expect(file.mode).toBe("bulk");
  expect(file.rows[0]?.identifier).toBeUndefined();
  const school = file.rows[1]!;
  expect(school).toMatchObject({
    sourcedId: "002",
    name: "École, Nord",
    type: "ext:academy",
    identifier: "009",
    parentSourcedId: "001",
    "metadata.zone": "A"
  });
  expectTypeOf(school.parentSourcedId).toEqualTypeOf<RecordId<"orgs"> | undefined>();
  expectTypeOf(school.sourcedId).not.toEqualTypeOf<string>();
});

it("checks both directions of the manifest inventory and integration requirements", () => {
  const only = [{ name: "manifest.csv", content: manifest.replace("orgs,bulk", "orgs,absent") }];
  expect(api.validate(only)).toEqual({ valid: true, diagnostics: [], referenceCheck: "standalone" });
  const required = createOneRoster({ version: "1.2", requiredFiles: ["orgs.csv"] });
  expect(required.validate(only).valid).toBe(false);
  const bad =
    manifest
      .replace("1.0", "2.0")
      .replace("1.2", "1.1")
      .replace("file.users,absent", "file.wrong,absent")
      .replace("file.roles,absent", "file.roles,Bulk")
      .replace("file.classes,absent", "file.classes,delta") + "file.orgs,bulk\n";
  const result = api.parse([
    ...upload(orgs, bad),
    ...upload(),
    { name: "child/users.csv", content: "" },
    { name: "other.csv", content: "" },
    { name: "courses.csv", content: "" }
  ]);
  expect(result.valid).toBe(false);
  expect(result).not.toHaveProperty("data");
  expect(result.diagnostics.map((d) => d.code)).toEqual(
    expect.arrayContaining([
      "invalid_version",
      "invalid_version",
      "unknown_property",
      "missing_property",
      "invalid_declaration",
      "duplicate_property",
      "duplicate_file",
      "nested_file",
      "unknown_file",
      "missing_file",
      "undeclared_file"
    ])
  );
  expect(api.validate([]).valid).toBe(false);
  expect(api.validate(upload(orgs, only[0]!.content)).valid).toBe(false);
});

it.each([
  [Uint8Array.of(0xc0, 0x80), "invalid_utf8"],
  ["", "invalid_header"],
  [header + "\n", "empty_file"],
  [orgs.replace("name", "Name"), "invalid_header"],
  [orgs.replace("name,type", "type,name"), "invalid_header"],
  [orgs.replace("metadata.zone", "zone"), "invalid_header"],
  [orgs.replace("metadata.zone", "metadata.zone,metadata.zone"), "invalid_header"],
  [orgs + "003,,,West\n", "invalid_width"],
  [orgs.replace("District", '"District'), "invalid_quote"],
  [orgs.replace("District", 'Di"strict'), "invalid_quote"],
  [orgs.replace("District", '"Di"strict'), "invalid_quote"],
  [orgs.replace("District", '"Di\rstrict"'), "invalid_character"]
] as const)("rejects invalid CSV input %#", (content, code) => {
  const result = api.parse(upload(content));
  expect(result.valid).toBe(false);
  expect(result.diagnostics).toContainEqual(expect.objectContaining({ code, file: "orgs.csv" }));
  expect(JSON.stringify(result.diagnostics)).not.toContain("District");
});

const flexible = createOneRoster({ version: "1.2", allowUnorderedHeaders: true });
const reordered = `type,name,sourcedId,status,dateLastModified,identifier,parentSourcedId,metadata.zone
district,District,001,,,,,
ext:academy,"École, Nord",002,,,009,001,A
`;

it("only accepts reordered columns by opt-in and preserves the original preview", () => {
  const input = upload(reordered);
  for (const strict of [api, createOneRoster({ version: "1.2", allowUnorderedHeaders: false })]) {
    expect(strict.parse(input)).toMatchObject({ valid: false, diagnostics: [{ code: "invalid_header" }] });
  }
  expect(flexible.parse(upload())).toEqual(api.parse(upload()));
  const parsed = flexible.parse(input, { includeCsv: true });
  if (!parsed.valid) throw Error(JSON.stringify(parsed.diagnostics));
  expect(parsed.diagnostics).toMatchObject([
    { code: "unordered_headers", severity: "warning", file: "orgs.csv", record: 1 }
  ]);
  expect(flexible.validate(input)).toEqual({
    valid: true, diagnostics: parsed.diagnostics, referenceCheck: "standalone"
  });
  expect(parsed.data.csv?.[1]?.headers).toEqual(reordered.split("\n")[0]!.split(","));
  expect(parsed.data.csv?.[1]?.rows[1]).toEqual(["ext:academy", "École, Nord", "002", "", "", "009", "001", "A"]);
  expect(parsed.data.files["orgs.csv"]?.rows[1]).toMatchObject({
    sourcedId: "002", type: "ext:academy", name: "École, Nord", "metadata.zone": "A"
  });
  const output = flexible.write(parsed.data);
  if (!output.valid) throw Error("Expected canonical output");
  expect(output.data[1]?.content.split("\r\n")[0]).toBe(header + ",metadata.zone");
  expect(api.parse(output.data)).toEqual(api.parse(upload()));
});

it("does not allow metadata in a reordered manifest", () => {
  const result = flexible.validate(upload(orgs, "value,propertyName,metadata.source\n"));
  expect(result.valid).toBe(false);
  expect(result.diagnostics).toContainEqual(
    expect.objectContaining({ file: "manifest.csv", code: "invalid_header", severity: "error" })
  );
});

it.each([
  reordered.replace("type,", ""),
  reordered.replace("identifier,", ""),
  reordered.replace("type,", "Type,"),
  reordered.replace("name,", "other,"),
  reordered.replace("name,", "type,"),
  reordered.replace("metadata.zone", "metadata.zone,metadata.zone"),
  reordered.replace("parentSourcedId,metadata.zone", "metadata.zone,parentSourcedId"),
  reordered.replace("metadata.zone", "extra")
])("still rejects invalid header sets with allowUnorderedHeaders %#", content => {
  expect(flexible.parse(upload(content))).toMatchObject({
    valid: false, diagnostics: [{ code: "invalid_header", severity: "error" }]
  });
});

it.each([
  [reordered.replace("001,A", "001,A,B"), "invalid_width"],
  [reordered.replace("ext:academy", "invalid"), "invalid_field"],
  [reordered.replace("001,A", "999,A"), "missing_reference"]
])("still validates reordered records %#", (content, code) => {
  const result = flexible.parse(upload(content));
  expect(result.valid).toBe(false);
  expect(result.diagnostics).toContainEqual(expect.objectContaining({ code, severity: "error", record: 3 }));
  expect(result).not.toHaveProperty("data");
});

const vendor = createOneRoster({ version: "1.2", ignoreUnknownHeaders: true });
const vendorOrgs = `sourcedId,buildingCode,status,dateLastModified,name,type,identifier,parentSourcedId,metadata.zone,42
001,"private,code",,,District,district,,,,notes
002,other,,,"École, Nord",ext:academy,009,001,A,notes
`;

it("ignores vendor columns only on request and preserves their original preview positions", () => {
  const input = upload(vendorOrgs);
  for (const strict of [api, flexible, createOneRoster({ version: "1.2", ignoreUnknownHeaders: false })]) {
    expect(strict.validate(input)).toMatchObject({ valid: false, diagnostics: [{ code: "invalid_header" }] });
  }
  expect(vendor.parse(upload())).toEqual(api.parse(upload()));
  const result = vendor.parse(input, { includeCsv: true });
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  expect(result.diagnostics).toMatchObject(["buildingCode", "42"].map(field => ({
    severity: "warning", code: "unknown_header_ignored", file: "orgs.csv", record: 1, field
  })));
  expect(JSON.stringify(result.diagnostics)).not.toContain("private");
  expect(vendor.validate(input)).toEqual({
    valid: true, diagnostics: result.diagnostics, referenceCheck: "standalone"
  });
  expect(result.data.csv?.[1]?.headers).toEqual(vendorOrgs.split("\n")[0]!.split(","));
  expect(result.data.csv?.[1]?.rows[0]).toEqual([
    "001", "private,code", "", "", "District", "district", "", "", "", "notes"
  ]);
  const original = api.parse(upload());
  if (!original.valid) throw Error("Expected valid reference file");
  expect(result.data.files).toEqual(original.data.files);
  expect(vendor.write(result.data)).toEqual(api.write(original.data));
});

it.each([
  vendorOrgs.replace("buildingCode", "42"),
  vendorOrgs.replace("buildingCode", ""),
  vendorOrgs.replace("buildingCode", "metadata."),
  vendorOrgs.replace("buildingCode", "metadata.site"),
  vendorOrgs.replace("identifier,", ""),
  vendorOrgs.replace("name,type", "Name,type"),
  vendorOrgs.replace("type,", "otherType,"),
  vendorOrgs.replace("name,type", "type,name")
])("still enforces the standard header contract when ignoring extra columns %#", content => {
  expect(vendor.parse(upload(content))).toMatchObject({
    valid: false, diagnostics: [{ code: "invalid_header", severity: "error" }]
  });
});

it.each([
  [vendorOrgs.replace("other,", ""), "invalid_width"],
  [vendorOrgs.replace("other,", 'oth"er,'), "invalid_quote"],
  [vendorOrgs.replace("ext:academy", "invalid"), "invalid_field"],
  [vendorOrgs.replace("001,A", "999,A"), "missing_reference"]
])("validates structure and recognized cells with extra columns %#", (content, code) => {
  const result = vendor.parse(upload(content));
  expect(result.valid).toBe(false);
  expect(result.diagnostics).toContainEqual(expect.objectContaining({ code, record: 3, severity: "error" }));
  expect(result).not.toHaveProperty("data");
});

const partial = createOneRoster({ version: "1.2", allowMissingOptionalHeaders: true });
const shortOrgs = `sourcedId,status,dateLastModified,name,type,parentSourcedId,metadata.zone
001,,,District,district,,
002,,,School,school,001,A
`;

it("accepts omitted optional columns only by request and restores blank cells on export", () => {
  const input = upload(shortOrgs);
  for (const strict of [api, flexible, vendor, createOneRoster({ version: "1.2", allowMissingOptionalHeaders: false })]) {
    expect(strict.parse(input)).toMatchObject({ valid: false, diagnostics: [{ code: "invalid_header" }] });
  }
  expect(partial.parse(upload())).toEqual(api.parse(upload()));
  const result = partial.parse(input, { includeCsv: true });
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  expect(result.diagnostics).toMatchObject([
    { code: "missing_optional_header", severity: "warning", file: "orgs.csv", record: 1, field: "identifier" }
  ]);
  expect(partial.validate(input)).toMatchObject({ valid: true, diagnostics: result.diagnostics });
  expect(result.data.csv?.[1]?.headers).toEqual(shortOrgs.split("\n")[0]!.split(","));
  expect(result.data.csv?.[1]?.rows[1]).toEqual(["002", "", "", "School", "school", "001", "A"]);
  const school = result.data.files["orgs.csv"]!.rows[1]!;
  expect(school.identifier).toBeUndefined();
  expect(school).toMatchObject({ parentSourcedId: "001", "metadata.zone": "A" });
  const output = partial.write(result.data);
  if (!output.valid) throw Error("Expected canonical output");
  expect(output.data[1]?.content).toContain(header + ",metadata.zone");
  expect(output.data[1]?.content).toContain("002,,,School,school,,001,A");
  expect(api.parse(output.data)).toMatchObject({ valid: true, diagnostics: [] });
});

it("defaults omitted lists and warns once per missing header in a delta", () => {
  const result = partial.parse([
    { name: "manifest.csv", content: manifest.replace("orgs,bulk", "orgs,absent").replace("resources,absent", "resources,delta") },
    { name: "resources.csv", content: "sourcedId,status,dateLastModified,vendorResourceId\nR,active,2025-01-01T00:00:00.000Z,V" }
  ]);
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  expect(result.data.files["resources.csv"]?.rows[0]?.roles).toEqual([]);
  expect(result.diagnostics).toMatchObject(["title", "roles", "importance", "vendorId", "applicationId"].map(field => ({
    code: "missing_optional_header", field, severity: "warning"
  })));
});

it.each([
  "type,name", "name,name,type", "name,type,extra", "name,metadata.site,type"
])("checks the remaining header structure for %s", fields => {
  const content = shortOrgs.replace("name,type", fields);
  expect(partial.validate(upload(content))).toMatchObject({ valid: false, diagnostics: [{ code: "invalid_header" }] });
});

it.each(["sourcedId", "name", "type", "status", "dateLastModified"])("still requires %s in bulk headers", field => {
  const result = partial.validate(upload(shortOrgs.replace(field + ",", "")));
  expect(result).toMatchObject({ valid: false, diagnostics: [{ code: "invalid_header" }] });
});

it("requires both manifest headers and checks row width against the supplied header", () => {
  expect(partial.validate(upload(orgs, manifest.replace(",value", ""))).diagnostics).toContainEqual(
    expect.objectContaining({ code: "invalid_header", file: "manifest.csv" })
  );
  expect(partial.validate(upload(orgs.replace("identifier,", ""))).diagnostics).toContainEqual(
    expect.objectContaining({ code: "invalid_width", record: 2 })
  );
});

it("counts logical records once, accumulates cell issues, and redacts values", () => {
  const result = api.parse(
    upload(`${header}
001,,,"School
North",school,,
invalid id,wrong,2023-02-29T00:00:00.000Z,,private-secret,,bad id
002,,,School,ext:,,
`)
  );
  expect(result.valid).toBe(false);
  expect(JSON.stringify(result)).not.toContain("private-secret");
  for (const field of ["sourcedId", "status", "dateLastModified", "name", "type", "parentSourcedId"]) {
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({
        file: "orgs.csv",
        record: 3,
        field,
        severity: "error",
        code: "invalid_field"
      })
    );
  }
  expect(result.diagnostics).toContainEqual(expect.objectContaining({ record: 4, field: "type" }));
});

const delta = "002,active,2025-01-20T00:00:00.000Z,West,school,,001";
it("uses effective modes for references while retaining manifest hints", () => {
  const result = api.parse(upload(header + "\n" + delta));
  expect(result.valid).toBe(true);
  if (!result.valid) throw Error("Expected a standalone delta");
  expect(result.data.manifest["file.orgs"]).toBe("bulk");
  expect(result.data.files["orgs.csv"]?.mode).toBe("delta");
  expect(result.diagnostics).toContainEqual(
    expect.objectContaining({ code: "mode_mismatch", severity: "warning" })
  );
  const bulk = upload(header + "\n002,,,West,school,,001", manifest.replace("orgs,bulk", "orgs,delta"));
  expect(api.validate(bulk).diagnostics).toContainEqual(
    expect.objectContaining({
      code: "missing_reference",
      severity: "error",
      record: 2,
      field: "parentSourcedId"
    })
  );
});

it.each([
  "001,active,,School,school,,",
  "001,,2025-01-20T00:00:00.000Z,School,school,,",
  delta.replace(".000", ""),
  delta + "\n001,,,School,school,,",
  delta + "\n" + delta
])("rejects inconsistent or duplicate rows %#", (rows) => {
  expect(api.validate(upload(header + "\n" + rows)).valid).toBe(false);
});

it("writes unbranded authored organizations and re-exports parsed files with their effective mode", () => {
  const authored = {
    files: {
      "orgs.csv": {
        mode: "bulk",
        rows: [
          { sourcedId: "001", type: "district", name: "District" },
          {
            sourcedId: "002",
            type: "ext:academy",
            name: "École, Nord",
            identifier: "009",
            parentSourcedId: "001",
            "metadata.zone": "A"
          }
        ]
      }
    }
  } as const;
  expect(api.validate(authored).valid).toBe(true);
  const output = api.write(authored);
  expect(output.valid).toBe(true);
  if (!output.valid) throw Error("Expected CSVs");
  expect(output.data).toEqual(
    upload(
      orgs.replaceAll("\n", "\r\n"),
      manifest.replace("source.systemName,Example\n", "").replaceAll("\n", "\r\n")
    )
  );
  const parsed = api.parse(upload(orgs, manifest.replace("orgs,bulk", "orgs,delta")));
  if (!parsed.valid) throw Error("Expected a mode warning");
  const again = api.write(parsed.data);
  if (!again.valid) throw Error("Expected an export");
  expect(again.data[0]?.content).toBe(manifest.replaceAll("\n", "\r\n"));
  expect(again.data[1]).toEqual(output.data[1]);
  expect(api.parse(again.data).diagnostics).toEqual([]);
});

it("rejects invalid authored records before writing any CSVs", () => {
  const school = { sourcedId: "01", name: "School", type: "school" } as const;
  for (const file of [
    { mode: "bulk", rows: [] },
    { mode: "delta", rows: [school] },
    { mode: "bulk", rows: [{ ...school, parentSourcedId: "gone" }] },
    { mode: "bulk", rows: [{ ...school, name: "School\rNorth" }] },
    { mode: "bulk", rows: [{ ...school, extra: "drop?" }] }
  ] as const) {
    const input = { files: { "orgs.csv": file } };
    expect(api.validate(input).valid).toBe(false);
    const output = api.write(input);
    expect(output.valid).toBe(false);
    expect(output).not.toHaveProperty("data");
  }
});

it("keeps authored source metadata and text safe to read as UTF-8 CSV", () => {
  expect(api.write({ files: {}, manifest: { "source.systemName": "A\rB" } }).valid).toBe(false);
  const input = upload(orgs.replace("District", "\ud800"));
  expect(api.validate(input).valid).toBe(false);
  expect(
    api.write({
      files: { "orgs.csv": { mode: "bulk", rows: [{ sourcedId: "001", name: "\ud800", type: "school" }] } }
    }).valid
  ).toBe(false);
});

const externalParent = upload(header + "\n" + delta, manifest.replace("orgs,bulk", "orgs,delta"));

it("locates unresolved external references in a standalone Delta file", () => {
  const verdict = {
    valid: true,
    referenceCheck: "standalone",
    diagnostics: [
      {
        file: "orgs.csv",
        record: 2,
        field: "parentSourcedId",
        severity: "warning",
        code: "unresolved_reference"
      }
    ]
  };
  expect(api.parse(externalParent)).toMatchObject(verdict);
  expect(api.validate(externalParent)).toMatchObject(verdict);
});

it("resolves a Delta parent against a previously parsed Receiver snapshot", () => {
  const baseline = api.parse(upload(header + "\n001,,,District,district,,"));
  if (!baseline.valid) throw Error("Expected a valid district");
  const receiver = createOneRoster({
    version: "1.2",
    receiverSnapshot: baseline.data
  });
  const parsed = receiver.parse(externalParent);
  expect(parsed).toMatchObject({
    valid: true,
    referenceCheck: "receiver",
    diagnostics: []
  });
  if (!parsed.valid) throw Error("Expected a resolved parent");
  expect(parsed.data.files["orgs.csv"]?.rows).toHaveLength(1);
  expect(receiver.write(parsed.data)).toMatchObject({
    valid: true,
    referenceCheck: "receiver",
    diagnostics: []
  });
});

it("rejects a Delta target missing from both the exchange and Receiver snapshot", () => {
  const receiver = createOneRoster({
    version: "1.2",
    receiverSnapshot: { files: {} }
  });
  const parsed = receiver.parse(externalParent);
  expect(parsed).not.toHaveProperty("data");
  expect(receiver.validate(externalParent)).toEqual(parsed);
  expect(parsed).toMatchObject({
    valid: false,
    referenceCheck: "receiver",
    diagnostics: [
      {
        file: "orgs.csv",
        record: 2,
        field: "parentSourcedId",
        severity: "error",
        code: "missing_reference"
      }
    ]
  });
  const parent = "001,active,2025-01-20T00:00:00.000Z,District,district,,";
  const complete = upload([header, delta, parent].join("\n"), manifest.replace("orgs,bulk", "orgs,delta"));
  expect(receiver.validate(complete)).toMatchObject({
    valid: true,
    diagnostics: []
  });
});

it("requires Bulk targets in the exchange even if known to the receiver", () => {
  const receiver = createOneRoster({
    version: "1.2",
    receiverSnapshot: {
      files: { "orgs.csv": { rows: [{ sourcedId: "001" }] } }
    }
  });
  expect(receiver.parse(upload(header + "\n002,,,West,school,,001"))).toMatchObject({
    valid: false,
    referenceCheck: "receiver",
    diagnostics: [{ code: "missing_reference", severity: "error" }]
  });
});

it("checks processing fields and indexes IDs even when other fields are invalid", () => {
  const result = api.parse(
    upload(`${header}
001,active,,,district,,
002,,,School,school,,001
`)
  );
  expect(result.diagnostics).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ code: "invalid_field", field: "name", record: 2 }),
      expect.objectContaining({ code: "incomplete_mode", field: "dateLastModified", record: 2 })
    ])
  );
  expect(result.diagnostics.some((d) => d.code === "missing_reference")).toBe(false);
});

it("can retain ordered CSV cells for previews including the manifest and blank values", () => {
  const parsed = api.parse(upload(), { includeCsv: true });
  if (!parsed.valid) throw Error("expected valid files");
  expect(parsed.data.csv?.[0]?.rows[0]).toEqual(["manifest.version", "1.0"]);
  expect(parsed.data.csv?.[1]).toEqual({
    name: "orgs.csv",
    headers: [...header.split(","), "metadata.zone"],
    rows: [
      ["001", "", "", "District", "district", "", "", ""],
      ["002", "", "", "École, Nord", "ext:academy", "009", "001", "A"]
    ]
  });
});
