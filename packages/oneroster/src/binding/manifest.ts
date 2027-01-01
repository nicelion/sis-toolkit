import { invalidText, type CsvRow } from "./csv.js";
import { kinds, type CsvManifest, type DataFilename } from "./schema.js";
import type { Issue, Report } from "./diagnostics.js";

export const filenames = new Set<string>(kinds.map((kind) => `${kind}.csv`));
const versions = { "manifest.version": "1.0", "oneroster.version": "1.2" };
const required = new Set([...Object.keys(versions), ...kinds.map((kind) => `file.${kind}`)]);

export function readManifest(rows: CsvRow[], issue: Issue): CsvManifest {
  const values = new Map<string, string>();
  rows.forEach(({ record, values: { propertyName: key = "", value = "" } }) => {
    if (!required.has(key) && key !== "source.systemName" && key !== "source.systemCode") {
      issue("unknown_property", "Unknown manifest property.", record, "propertyName");
    } else if (values.has(key)) {
      issue("duplicate_property", "Repeated manifest property.", record, "propertyName");
    } else {
      values.set(key, value);
      if (Object.hasOwn(versions, key) && value !== versions[key as keyof typeof versions]) {
        issue("invalid_version", "Expected manifest version 1.0 and OneRoster version 1.2.", record, "value");
      } else if (key.startsWith("file.") && !["absent", "bulk", "delta"].includes(value)) {
        issue("invalid_declaration", "Expected absent, bulk or delta.", record, "value");
      }
    }
  });
  for (const key of required) {
    if (!values.has(key))
      issue("missing_property", `Missing required property ${key}.`, undefined, "propertyName");
  }
  return Object.fromEntries(values) as CsvManifest;
}

export function checkInventory(
  names: Set<string>,
  manifest: CsvManifest | undefined,
  requiredFiles: readonly DataFilename[],
  report: Report
) {
  for (const file of requiredFiles) {
    if (!names.has(file)) report.file(file)("required_file", "This integration requires this file.");
  }
  if (!manifest) return;
  for (const kind of kinds) {
    const file = `${kind}.csv`;
    const hint = manifest[`file.${kind}`];
    if (hint === "absent" && names.has(file)) {
      report.file(file)("undeclared_file", "The manifest declares this supplied file absent.");
    }
    if ((hint === "bulk" || hint === "delta") && !names.has(file)) {
      report.file(file)("missing_file", "Declared file is missing.");
    }
  }
}

export function makeManifest(
  files: Partial<Record<DataFilename, { mode: "bulk" | "delta" }>>,
  issue: Issue,
  source?: Pick<CsvManifest, "source.systemName" | "source.systemCode">
): CsvManifest {
  const manifest = {
    ...versions,
    ...Object.fromEntries(kinds.map((kind) => [`file.${kind}`, files[`${kind}.csv`]?.mode ?? "absent"]))
  } as CsvManifest;
  for (const key of ["source.systemName", "source.systemCode"] as const) {
    const value = source?.[key];
    if (value === undefined) continue;
    if (typeof value !== "string" || invalidText.test(value)) {
      issue("invalid_field", "Expected Unicode text without carriage returns.", undefined, key);
    } else {
      manifest[key] = value;
    }
  }
  return manifest;
}
