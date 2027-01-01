import { compileRules, optionalHeader, type ValidationRules } from "./header-rules.js";
export type { ValidationRules } from "./header-rules.js";
import { unzipSync, zipSync, strToU8 } from "fflate";
import { decodeRow, encodeRow } from "./codec.js";
import { Records, indexSnapshot, type ReceiverSnapshot } from "./records.js";
import { readCsv, metadataKey, stringifyCsv } from "./csv.js";
import {
  schemas,
  type DataFilename,
  type ParsedFileSet,
  type AuthoredFileSet,
  type SupportedFile,
  type Kind
} from "./schema.js";
import { Report, type CsvResult, type CsvValidation } from "./diagnostics.js";
import { checkInventory, filenames, readManifest, makeManifest } from "./manifest.js";

export type {
  CsvManifest,
  ParsedFileSet,
  AuthoredFileSet,
  RecordId,
  DataFilename,
  Mode,
  Kind
} from "./schema.js";
export type { Diagnostic, CsvValidation, CsvResult } from "./diagnostics.js";

export type { ReceiverSnapshot } from "./records.js";

/**
 * One file in a loose CSV exchange, including the manifest.
 *
 * Pass an array of entries to {@link CsvBinding.parse}. Keep the original names so
 * duplicate, unknown, and nested files can be diagnosed. A byte array in `content`
 * represents one CSV. A byte array passed directly to `parse` represents a ZIP.
 *
 * @example
 * ```ts
 * import type { NamedCsv } from "@nicelion/oneroster";
 *
 * function organizationFiles(manifest: string, organizations: Uint8Array): NamedCsv[] {
 *   return [
 *     { name: "manifest.csv", content: manifest },
 *     { name: "orgs.csv", content: organizations }
 *   ];
 * }
 * ```
 */
export interface NamedCsv {
  /** Original filename including the extension, with no directory prefix. */
  name: string;
  /** Decoded CSV text or UTF-8 bytes. A leading byte order mark is accepted. */
  content: string | Uint8Array;
}

/**
 * A ZIP that can be read asynchronously, including a browser File or Blob.
 *
 * Await `parse` or `validate` for this input. The package reads the complete archive into memory.
 *
 * @example
 * ```ts
 * import { createOneRoster, type ZipUpload } from "@nicelion/oneroster";
 *
 * async function checkUpload(upload: ZipUpload) {
 *   const api = createOneRoster({ version: "1.2" });
 *   const result = await api.validate(upload);
 *   return result.diagnostics;
 * }
 * ```
 */
export interface ZipUpload {
  /**
   * Read the complete ZIP.
   * @returns A promise for the archive bytes. If it rejects, the binding reports `invalid_zip`.
   */
  arrayBuffer(): Promise<ArrayBuffer>;
}

/**
 * In-memory input that both Node.js and browsers can process synchronously.
 *
 * Supply all loose files as {@link NamedCsv} entries or one ZIP as bytes.
 * Node paths and asynchronous {@link ZipUpload} objects have separate overloads.
 *
 * @example
 * ```ts
 * import { createOneRoster, type CsvInput } from "@nicelion/oneroster";
 *
 * function countFiles(input: CsvInput) {
 *   const result = createOneRoster({ version: "1.2" }).parse(input);
 *   if (!result.valid) throw new Error(JSON.stringify(result.diagnostics));
 *   return Object.keys(result.data.files).length; // Excludes the manifest
 * }
 * ```
 */
export type CsvInput = readonly NamedCsv[] | Uint8Array | ArrayBuffer;

/**
 * Rules shared by every operation on the instance returned by {@link createOneRoster}.
 *
 * Use a separate instance for a full import and a partial update if they require different files.
 * Every supplied file is validated even when it is absent from the required list.
 *
 * @example
 * ```ts
 * import { createOneRoster, type BindingOptions } from "@nicelion/oneroster";
 *
 * const options: BindingOptions = {
 *   version: "1.2",
 *   requiredFiles: ["users.csv", "roles.csv"]
 * };
 * const api = createOneRoster(options);
 * console.log(api.validate({ files: {} }).valid); // false
 * ```
 */
export interface BindingOptions {
  /** Exchange version declared by the OneRoster CSV 1.2.1 binding. */
  version: "1.2";
  /**
   * Accept reordered standard columns in data files and the manifest. Defaults to `false`.
   * Each affected file produces an `unordered_headers` warning on record 1.
   * Names must still match exactly, occur once, and precede any metadata columns.
   * Previews retain input order. The writer always emits standard order.
   */
  allowUnorderedHeaders?: boolean;
  /**
   * Ignore extra named CSV columns in data files and the manifest. Defaults to `false`.
   * Each ignored column produces an `unknown_header_ignored` warning on record 1.
   * Its cells remain visible in the CSV preview but are omitted from typed records
   * and re-exports. This option alone leaves header order and completeness checks
   * in place. Valid metadata is preserved.
   */
  ignoreUnknownHeaders?: boolean;
  /**
   * Accept omitted optional data columns as blank cells. Defaults to `false`.
   * Each omission produces a `missing_optional_header` warning on record 1.
   * Both manifest headers, required fields, `status`, and `dateLastModified` must
   * still be present. Previews preserve the input and exports restore all columns.
   */
  allowMissingOptionalHeaders?: boolean;
  /**
   * Known target IDs for delta references. Omitting this option allows external
   * references with warnings. Passing `{ files: {} }` makes every missing target an error.
   */
  receiverSnapshot?: ReceiverSnapshot;
  /**
   * Data files required on import and export. Defaults to an empty list.
   * The manifest is always required on input and generated on output.
   */
  requiredFiles?: readonly DataFilename[];
  /**
   * Override header presence and parsing per data file on CSV and ZIP imports.
   * Both default to true. Explicit presence rules override `allowMissingOptionalHeaders`.
   * Skipped cells remain in previews but are excluded from typed records.
   * See [header rules](/library/validation#configure-individual-headers).
   */
  validationRules?: ValidationRules;
}

/** @inline */
interface ParseOptions {
  /** Retain the manifest and data files as ordered headers and string cells alongside typed records. */
  includeCsv?: boolean;
}

/** @inline */
type WrittenCsv = {
  /** Filename to use at the root of the exchange. */
  name: string;
  /** Complete CSV text including the header. Encode as UTF-8 when saving. */
  content: string;
};

/**
 * Operations for reading, checking, and publishing exchanges under one configuration.
 *
 * Call `parse` when you need records, `validate` when you only need diagnostics,
 * and `write` to publish records. All three validate their inputs. Check `valid`
 * before accessing `data` and inspect warnings even on success.
 *
 * @typeParam Rules - Per-file rules inferred from the configuration. Skipped fields are omitted from parsed rows.
 * @typeParam Path - Node accepts string paths. The browser uses `never` to disable paths.
 * @example
 * ```ts
 * import { createOneRoster } from "@nicelion/oneroster";
 *
 * const api = createOneRoster({ version: "1.2" });
 * const loose = api.write({ files: {} });
 * if (!loose.valid) throw new Error(JSON.stringify(loose.diagnostics));
 *
 * const parsed = api.parse(loose.data, { includeCsv: true });
 * if (parsed.valid) {
 *   console.log(parsed.data.csv?.[0]?.name); // manifest.csv
 *   const zip = api.write(parsed.data, "zip");
 *   if (zip.valid) console.log(api.validate(zip.data).valid); // true
 * }
 * ```
 */
export interface CsvBinding<Path extends string = never, Rules extends ValidationRules = {}> {
  /**
   * Read and validate a complete exchange synchronously.
   *
   * @param input - Named CSVs including the manifest, ZIP bytes, or a Node path to a ZIP or directory.
   * @param options - Set `includeCsv` to keep ordered string cells alongside the typed rows.
   * @returns The parsed file set and warnings on success. Failures such as an unreadable
   * path (`read_error`) or corrupt archive (`invalid_zip`) return diagnostics without data.
   */
  parse(input: CsvInput | Path, options?: ParseOptions): CsvResult<ParsedFileSet<Rules>>;
  /**
   * Read a ZIP upload asynchronously and apply the same checks as for ZIP bytes.
   *
   * @param input - A File, Blob, or another object with an asynchronous `arrayBuffer()` method.
   * @param options - Request a CSV preview with `includeCsv`. The default omits it.
   * @returns A promise for the parsed result. A rejected byte read resolves to an invalid
   * result with an `invalid_zip` diagnostic.
   */
  parse(input: ZipUpload, options?: ParseOptions): Promise<CsvResult<ParsedFileSet<Rules>>>;
  /**
   * Check a file set synchronously without returning records.
   *
   * @param input - An upload in memory, a Node path, or authored files with explicit modes.
   * @returns A verdict, diagnostics, and the reference check used. For an upload,
   * the verdict matches `parse`. For authored records the same checks run as for `write`.
   */
  validate(input: CsvInput | Path | AuthoredFileSet): CsvValidation;
  /**
   * Check a ZIP upload asynchronously without retaining a parsed result.
   *
   * @param input - A File, Blob, or other asynchronous ZIP source.
   * @returns A promise for the verdict and diagnostics. A failed byte read produces
   * `valid: false` with code `invalid_zip`.
   */
  validate(input: ZipUpload): Promise<CsvValidation>;
  /**
   * Validate records and produce loose CSVs with a generated manifest.
   *
   * @param input - Authored records or a successful parse's `data`. Each included file
   * needs a mode and at least one row. The writer derives declarations from those modes.
   * @returns On success, `data` contains `{ name: string, content: string }` entries,
   * starting with `manifest.csv`. Validation errors prevent all output.
   */
  write(input: AuthoredFileSet): CsvResult<WrittenCsv[]>;
  /**
   * Validate records and package the manifest and data files in a ZIP.
   *
   * @param input - Authored or parsed records. Omitted files are declared absent.
   * @param format - Pass `"zip"` to request an archive instead of named CSV strings.
   * @returns ZIP bytes on success, or diagnostics without bytes on failure.
   * Save the returned bytes if delivery retries must be identical.
   */
  write(input: AuthoredFileSet, format: "zip"): CsvResult<Uint8Array>;
}

function unzip(input: Uint8Array | ArrayBuffer): NamedCsv[] {
  const names: string[] = [];
  const extracted = new Set<string>();
  const files = unzipSync(input instanceof Uint8Array ? input : new Uint8Array(input), {
    filter({ name }) {
      // Keep the entire inventory, but never let fflate overwrite a previous entry.
      names.push(name);
      if (extracted.has(name) || (name !== "manifest.csv" && !filenames.has(name))) return false;
      extracted.add(name);
      return true;
    }
  });
  return names.map((name) => ({ name, content: extracted.has(name) ? files[name]! : "" }));
}

function supported(name: string): name is SupportedFile {
  return Object.hasOwn(schemas, name);
}

/** Configure OneRoster 1.2 operations and optional required filenames. Unsupported versions throw a RangeError. */
export function configure<const Rules extends ValidationRules = {}, Path extends string = never>(
  config: BindingOptions & { validationRules?: Rules },
  readPath?: (path: Path) => CsvInput
): CsvBinding<Path, Rules>;
export function configure(config: BindingOptions, readPath?: (path: string) => CsvInput): CsvBinding<string> {
  if (config.version !== "1.2") throw new RangeError("Expected OneRoster version 1.2.");
  const receiver = config.receiverSnapshot && indexSnapshot(config.receiverSnapshot);
  const required = config.requiredFiles ?? [];
  const policies = compileRules(config.validationRules);
  const allowUnorderedHeaders = config.allowUnorderedHeaders === true;
  const allowMissingOptionalHeaders = config.allowMissingOptionalHeaders === true;
  const ignoreUnknownHeaders = config.ignoreUnknownHeaders === true;

  const referenceCheck = receiver ? "receiver" : "standalone";

  function failure(code: string, message: string, file: string): CsvResult<never> {
    return { valid: false, diagnostics: [{ severity: "error", code, message, file }], referenceCheck };
  }

  function invalidZip() {
    return failure("invalid_zip", "Could not read the ZIP archive.", "archive.zip");
  }

  function parse(input: ZipUpload, options?: ParseOptions): Promise<CsvResult<ParsedFileSet>>;
  function parse(input: CsvInput | string, options?: ParseOptions): CsvResult<ParsedFileSet>;
  function parse(input: CsvInput | string | ZipUpload, options?: ParseOptions) {
    if (typeof input === "string") {
      const file = input.split(/[/\\]/).pop() || ".";
      if (!readPath) return failure("read_error", "Paths require Node.", file);
      try {
        input = readPath(input);
      } catch {
        return failure("read_error", "Could not read the ZIP or directory.", file);
      }
    }
    if ("arrayBuffer" in input) return input.arrayBuffer().then((bytes) => parse(bytes, options), invalidZip);
    let entries: readonly NamedCsv[];
    try {
      entries = input instanceof Uint8Array || input instanceof ArrayBuffer ? unzip(input) : input;
    } catch {
      return invalidZip();
    }
    const report = new Report(referenceCheck);
    const files: ParsedFileSet["files"] = {};
    const records = new Records(report);
    const names = new Set<string>();
    const preview: ParsedFileSet["csv"] = options?.includeCsv ? [] : undefined;
    let manifest;
    for (const { name, content } of entries) {
      const issue = report.file(name);
      if (names.has(name)) {
        issue("duplicate_file", "Duplicate filename.");
        continue;
      }
      names.add(name);
      const policy = policies.get(name);
      function read(expected: string[], canOmit?: (key: string) => boolean) {
        const filePreview = preview && { name, headers: [], rows: [] };
        const rows = readCsv(content, expected, issue, {
          metadata: name !== "manifest.csv",
          canOmit,
          skipped: policy?.skipped,
          allowUnorderedHeaders,
          ignoreUnknownHeaders,
          preview: filePreview
        });
        if (filePreview) preview?.push(filePreview);
        return rows;
      }
      if (/[/\\]/.test(name)) {
        issue("nested_file", "Files must be at the root.");
      } else if (name === "manifest.csv") {
        manifest = readManifest(read(["propertyName", "value"]), issue);
      } else if (!filenames.has(name)) {
        issue("unknown_file", "Unknown OneRoster filename.");
      } else if (!supported(name)) {
        issue("unsupported_file", "No schema registered for this file.");
      } else {
        const shape = schemas[name].shape;
        const csv = read(Object.keys(shape), key => {
          const required = policy?.required.get(key);
          return required === undefined ? allowMissingOptionalHeaders && optionalHeader(shape, key) : !required;
        });
        const parsed = records.read(
          name,
          csv.map(({ record, values }) => ({
            record,
            values: decodeRow(name, values)
          })),
          policy?.skipped
        );
        Object.assign(files, { [name]: parsed });
      }
    }
    if (!manifest) report.file("manifest.csv")("missing_file", "The manifest is required.");
    checkInventory(names, manifest, required, report);
    records.resolve(receiver);
    if (manifest) {
      for (const [name, file] of Object.entries(files)) {
        const hint = manifest[`file.${name.slice(0, -4) as Kind}`];
        if (
          hint &&
          hint !== "absent" &&
          hint !== file.mode &&
          !report.diagnostics.some((d) => d.file === name && d.severity === "error")
        ) {
          report.file(name)(
            "mode_mismatch",
            "Using row mode instead of manifest hint.",
            2,
            "status",
            "warning"
          );
        }
      }
    }
    return report.result({ manifest: manifest!, files, ...(preview && { csv: preview }) });
  }

  function author(input: AuthoredFileSet): CsvResult<ParsedFileSet> {
    const report = new Report(referenceCheck);
    const files: ParsedFileSet["files"] = {};
    const records = new Records(report);
    for (const [name, file] of Object.entries(input.files)) {
      const issue = report.file(name);
      if (!supported(name)) {
        issue("unknown_file", "No schema registered for this file.");
        continue;
      }
      if (!file?.rows?.length) {
        issue("empty_file", "A supplied CSV requires at least one data row.");
        continue;
      }
      const parsed = records.read(
        name,
        file.rows.map((values, index) => ({ record: index + 2, values }))
      );
      if (parsed.mode !== file.mode)
        issue("invalid_mode", "Authored mode must match the records.", 2, "status");
      Object.assign(files, { [name]: parsed });
    }
    records.resolve(receiver);
    checkInventory(new Set(Object.keys(files)), undefined, required, report);
    const manifest = makeManifest(files, report.file("manifest.csv"), input.manifest);
    return report.result({ manifest, files });
  }

  function write(input: AuthoredFileSet): CsvResult<WrittenCsv[]>;
  function write(input: AuthoredFileSet, format: "zip"): CsvResult<Uint8Array>;
  function write(input: AuthoredFileSet, format?: "zip"): CsvResult<WrittenCsv[] | Uint8Array> {
    const result = author(input);
    if (!result.valid) return result;
    const { manifest, files } = result.data;
    const properties = Object.entries(manifest).map(([propertyName, value]) => ({ propertyName, value }));
    const data = [{ name: "manifest.csv", content: stringifyCsv(["propertyName", "value"], properties) }];
    for (const [name, file] of Object.entries(files)) {
      const headers = new Set(Object.keys(schemas[name as SupportedFile].shape));
      for (const row of file.rows) {
        for (const key of Object.keys(row)) if (metadataKey.test(key)) headers.add(key);
      }
      data.push({
        name,
        content: stringifyCsv(
          [...headers],
          file.rows.map((row) => encodeRow(name as SupportedFile, row))
        )
      });
    }
    if (format === "zip") {
      const files = Object.fromEntries(data.map(({ name, content }) => [name, strToU8(content)]));
      return { ...result, data: zipSync(files) };
    }
    return { ...result, data };
  }

  function verdict({ valid, diagnostics, referenceCheck }: CsvValidation): CsvValidation {
    return { valid, diagnostics, referenceCheck };
  }

  function validate(input: ZipUpload): Promise<CsvValidation>;
  function validate(input: CsvInput | string | AuthoredFileSet): CsvValidation;
  function validate(input: ZipUpload | CsvInput | string | AuthoredFileSet) {
    if (typeof input === "string") return verdict(parse(input));
    if ("arrayBuffer" in input) return parse(input).then(verdict);
    return verdict("files" in input ? author(input) : parse(input));
  }

  return { parse, validate, write };
}
