export * from "./public.js";
import { configure, type BindingOptions, type ValidationRules, type CsvBinding } from "./binding/index.js";

/**
 * Configure OneRoster 1.2 parsing, validation, and writing in a browser.
 *
 * Use bytes or named CSVs for synchronous calls. Await a File or Blob upload.
 * Filesystem paths are available only in Node.js.
 *
 * @typeParam Rules - Header rules inferred from the configuration.
 * @param config - Exchange version, required files, header rules, and optional receiver snapshot.
 * @returns A reusable binding that validates every supplied file, including optional ones.
 * @throws RangeError for an unsupported version, unknown header rule, or disabled mandatory field.
 * @throws TypeError for malformed header rule maps or non-boolean flags.
 * @example
 * ```ts
 * import { createOneRoster } from "@nicelion/oneroster";
 *
 * async function inspectUpload(file: File) {
 *   const api = createOneRoster({ version: "1.2" });
 *   return api.parse(file, { includeCsv: true });
 * }
 * ```
 */
export function createOneRoster<const Rules extends ValidationRules = {}>(
  config: BindingOptions & { validationRules?: Rules }
): CsvBinding<never, Rules> {
  return configure<Rules, never>(config);
}
