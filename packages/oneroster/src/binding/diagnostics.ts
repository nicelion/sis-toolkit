/**
 * One validation error or warning, with a location when available.
 *
 * Use `code` to group issues and `message` to explain them. A file-level issue can
 * omit both `record` and `field`. See [common codes and fixes](/library/validation).
 *
 * @example
 * ```ts
 * import type { Diagnostic } from "@nicelion/oneroster";
 *
 * function describe(issue: Diagnostic) {
 *   const location = [issue.file, issue.record, issue.field]
 *     .filter(part => part !== undefined).join(" / ");
 *   return `${location} — ${issue.message}`;
 * }
 * ```
 */
export interface Diagnostic {
  /** Errors prevent output. Warnings can accompany valid results. */
  severity: "error" | "warning";
  /** Stable identifier for application logic, for example `missing_reference`. */
  code: string;
  /** Explanation that omits raw cell values. */
  message: string;
  /** Filename or archive associated with this issue. */
  file: string;
  /** One-based CSV record number. The header counts as 1 and a multiline record counts once. */
  record?: number;
  /** Column name when the issue can be traced to one field. */
  field?: string;
}

/**
 * Verdict returned by `validate` and shared by parse and write results.
 *
 * A successful standalone check can still leave references for the receiver to resolve.
 * Inspect the warnings before deciding whether to import the exchange.
 *
 * @example
 * ```ts
 * import type { CsvValidation } from "@nicelion/oneroster";
 *
 * function hasUnresolvedTargets(result: CsvValidation) {
 *   return result.diagnostics.some(issue => issue.code === "unresolved_reference");
 * }
 * ```
 */
export interface CsvValidation {
  /** True when validation found no errors. */
  valid: boolean;
  /** All detected issues, including warnings on success. */
  diagnostics: Diagnostic[];
  /**
   * The configured reference policy. In `standalone` mode, external delta targets
   * produce warnings. In `receiver` mode, a target missing from both sources is an error.
   * Bulk targets must always resolve within the exchange.
   */
  referenceCheck: "standalone" | "receiver";
}

/**
 * Result of parsing or writing, including diagnostics on both success and failure.
 *
 * Check `valid` to narrow the result. Only the successful branch has a `data`
 * property. Use {@link CsvValidation} for a verdict without a payload.
 *
 * @typeParam T - Successful payload, such as a parsed file set, named CSVs, or ZIP bytes.
 * @example
 * ```ts
 * import type { CsvResult } from "@nicelion/oneroster";
 *
 * function requireData<T>(result: CsvResult<T>): T {
 *   if (!result.valid) throw new Error(JSON.stringify(result.diagnostics));
 *   return result.data;
 * }
 * ```
 */
export type CsvResult<T> = CsvValidation & (
  | {
      /** Validation succeeded. Check diagnostics for warnings. */
      valid: true;
      /** Complete payload from the requested operation. */
      data: T;
    }
  | {
      /** At least one error prevented the operation from producing data. */
      valid: false;
    }
);

export class Report {
  readonly diagnostics: Diagnostic[] = [];

  constructor(private readonly referenceCheck: CsvValidation["referenceCheck"]) {}

  file(file: string) {
    return (
      code: string,
      message: string,
      record?: number,
      field?: string,
      severity: Diagnostic["severity"] = "error"
    ) => {
      this.diagnostics.push({ severity, code, message, file, record, field });
    };
  }

  result<T>(data: T): CsvResult<T> {
    const diagnostics = this.diagnostics;
    const referenceCheck = this.referenceCheck;
    return diagnostics.some((d) => d.severity === "error")
      ? { valid: false, diagnostics, referenceCheck }
      : { valid: true, diagnostics, referenceCheck, data };
  }
}
export type Issue = ReturnType<Report["file"]>;
