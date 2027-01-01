import { strToU8, zipSync } from "fflate";
import {
  createOneRoster,
  type CsvInput,
  type CsvValidation,
  type DataFilename,
  type Diagnostic,
  type NamedCsv,
  type ParsedFileSet,
  type ReceiverSnapshot
} from "@nicelion/oneroster";

type Preview = NonNullable<ParsedFileSet["csv"]>;

/** Target the original row by exact filename and ID. A duplicate appends a copy of the row. */
export type ExportViolation = {
  /** Name of the serialized file, including its extension. */
  file: DataFilename;
  /** Exact source ID, including leading zeroes. */
  sourcedId: string;
} & (
  | {
      /** Append a duplicate row or replace the role with an invalid value. */
      kind: "duplicateId" | "invalidRole";
    }
  | {
      /** Clear a mandatory field or point a reference outside the known roster. */
      kind: "missingRequiredField" | "missingReference";
      /** Exact column name in the CSV. */
      field: string;
    }
  | {
      /** Supply a nonexistent calendar date. */
      kind: "invalidDate";
      /** Date or timestamp column to corrupt. */
      field: "startDate" | "beginDate" | "endDate" | "birthDate" | "dateLastModified";
    }
);

/** A successful setup means every requested diagnostic appeared at its target. */
export interface InvalidExport {
  /** Separate fixture in the source format. Retain these bytes for retries. */
  artifact: NamedCsv[] | Uint8Array;
  /** Original targets in request order. */
  violations: readonly ExportViolation[];
  /** Policy used to check both source and fixture. */
  referenceCheck: CsvValidation["referenceCheck"];
  /** Required diagnostic locations and codes, one per request. */
  expected: Required<Omit<Diagnostic, "message">>[];
  /** All parser diagnostics, including additional consequences of a mutation. */
  observed: Diagnostic[];
  /** Each request introduced its expected diagnostic. */
  matched: true;
}

/** Outcome of fixture setup. Only a successful setup returns an artifact. */
export type InvalidExportResult =
  | {
      /** The requested fixture was produced. */
      valid: true;
      /** Original source warnings. */
      diagnostics: Diagnostic[];
      /** Isolated, checked fixture. */
      data: InvalidExport;
    }
  | {
      /** Fixture creation failed. */
      valid: false;
      /** Source issues and setup failures, with zero-based request paths when available. */
      diagnostics: (Diagnostic | {
        /** Setup error. */
        severity: "error";
        /** Distinguishes invalid input from ineffective mutations. */
        code: "invalid_fixture_source" | "fixture_setup_failed";
        /** Explanation without raw cell values. */
        message: string;
        /** Request location when applicable. */
        path?: string;
      })[];
      /** False when the final check ran but missed a requested diagnostic. */
      matched?: false;
      /** Expectations when a final check ran. */
      expected?: InvalidExport["expected"];
      /** Parser output when a final check ran. */
      observed?: Diagnostic[];
    };

function serialize(files: Preview, zip: boolean) {
  function quote(cell: string) {
    return /[",\n\r]/.test(cell) ? '"' + cell.replaceAll('"', '""') + '"' : cell;
  }
  const entries = files.map(({ name, headers, rows }) => ({
    name,
    content: [headers, ...rows].map(row => row.map(quote).join(",")).join("\r\n") + "\r\n"
  }));
  if (!zip) return entries;
  return zipSync(Object.fromEntries(entries.map(({ name, content }) => [name, strToU8(content)])));
}

function missingId(source: ParsedFileSet, receiver?: ReceiverSnapshot) {
  const used = new Set<string>();
  for (const roster of [source, receiver]) {
    if (!roster) continue;
    for (const file of Object.values(roster.files)) {
      for (const row of file.rows) used.add(row.sourcedId);
    }
  }
  let index = 1;
  while (used.has("fixture-missing-" + index)) index++;
  return "fixture-missing-" + index;
}

function failure(message: string, index?: number) {
  return {
    severity: "error" as const,
    code: "fixture_setup_failed" as const,
    path: index === undefined ? "violations" : "violations[" + index + "]",
    message
  };
}

function targetField(violation: ExportViolation) {
  switch (violation?.kind) {
    case "duplicateId": return "sourcedId";
    case "invalidRole": return "role";
    case "missingReference":
    case "missingRequiredField": return violation.field;
    case "invalidDate":
      return ["startDate", "beginDate", "endDate", "birthDate", "dateLastModified"].includes(violation.field)
        ? violation.field : undefined;
  }
}

/**
 * Test only. Check serialized CSVs or ZIP bytes, change the parsed CSV cell
 * preview, then check the new artifact with the same reference policy. Save the
 * returned artifact separately for retries. A failed setup exposes no artifact.
 */
export function createInvalidExport(
  source: CsvInput,
  violations: readonly ExportViolation[],
  options: {
    /** IDs already known to the receiver, for checking delta references. */
    receiverSnapshot?: ReceiverSnapshot;
  } = {}
): InvalidExportResult {
  const binding = createOneRoster({ version: "1.2", receiverSnapshot: options.receiverSnapshot });
  const parsed = binding.parse(source, { includeCsv: true });
  if (!parsed.valid) {
    return {
      valid: false as const,
      diagnostics: [
        { severity: "error" as const, code: "invalid_fixture_source", message: "Expected a valid source exchange." },
        ...parsed.diagnostics
      ]
    };
  }

  const files = parsed.data.csv!;
  const expected: InvalidExport["expected"] = [];
  const errors = [];
  const touched = new Set<string>();
  let missing: string | undefined;
  if (!violations.length) errors.push(failure("Request at least one violation."));
  for (const [index, violation] of violations.entries()) {
    const field = targetField(violation);
    if (!field) {
      errors.push(failure("Expected a supported violation and field.", index));
      continue;
    }
    const { file, sourcedId, kind } = violation;
    const csv = files.find(entry => entry.name === file);
    const id = csv?.headers.indexOf("sourcedId") ?? -1;
    const position = csv?.rows.findIndex(row => row[id] === sourcedId) ?? -1;
    const row = csv?.rows[position];
    if (!csv || !row) {
      errors.push(failure("Expected an existing source row.", index));
      continue;
    }

    const column = csv.headers.indexOf(field);
    const key = JSON.stringify([file, sourcedId, field]);
    if (column < 0 || touched.has(key)) {
      errors.push(failure("Expected an existing field targeted only once.", index));
      continue;
    }
    touched.add(key);
    const location = { file, field, record: position + 2 };
    if (kind === "duplicateId") {
      csv.rows.push([...row]);
      expected.push({ file, field, record: csv.rows.length + 1, severity: "error", code: "duplicate_id" });
    } else if (kind === "missingReference") {
      missing ??= missingId(parsed.data, options.receiverSnapshot);
      row[column] = missing;
      const warning = parsed.referenceCheck === "standalone" && parsed.data.files[file]?.mode === "delta";
      expected.push(warning
        ? { ...location, severity: "warning", code: "unresolved_reference" }
        : { ...location, severity: "error", code: "missing_reference" });
    } else {
      row[column] = kind === "invalidDate" ? "2026-02-30" : kind === "invalidRole" ? "invalid" : "";
      expected.push({ ...location, severity: "error", code: "invalid_field" });
    }
  }
  if (errors.length) return { valid: false as const, diagnostics: [...parsed.diagnostics, ...errors] };

  const artifact = serialize(files, !Array.isArray(source));
  const observed = binding.parse(artifact).diagnostics;
  for (const [index, target] of expected.entries()) {
    const matches = (issue: Diagnostic) =>
      issue.code === target.code && issue.severity === target.severity && issue.file === target.file &&
      issue.record === target.record && issue.field === target.field;
    if (!observed.some(matches) || parsed.diagnostics.some(matches)) {
      errors.push(failure("The requested diagnostic was not introduced at this target.", index));
    }
  }
  if (errors.length) {
    return {
      valid: false as const, diagnostics: [...parsed.diagnostics, ...errors],
      matched: false as const, expected, observed
    };
  }
  const data: InvalidExport = {
    artifact, violations: violations.map(item => ({ ...item })), expected, observed,
    referenceCheck: parsed.referenceCheck, matched: true
  };
  return { valid: true as const, diagnostics: parsed.diagnostics, data };
}
