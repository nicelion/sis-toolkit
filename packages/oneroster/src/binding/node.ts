import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { configure, type BindingOptions, type ValidationRules, type CsvBinding, type CsvInput, type NamedCsv } from "./index.js";
import { filenames } from "./manifest.js";

function readDirectory(path: string, prefix = ""): NamedCsv[] {
  const entries: NamedCsv[] = [];
  for (const entry of readdirSync(path, { withFileTypes: true })) {
    const target = join(path, entry.name);
    const name = prefix + entry.name;
    if (entry.isDirectory()) {
      entries.push(...readDirectory(target, name + "/"));
    } else {
      if (!entry.isFile()) throw new Error("Expected a regular file.");
      const known = name === "manifest.csv" || filenames.has(name);
      entries.push({ name, content: known ? readFileSync(target) : "" });
    }
  }
  return entries;
}

function readPath(path: string): CsvInput {
  return statSync(path).isDirectory() ? readDirectory(path) : readFileSync(path);
}

/**
 * Configure OneRoster 1.2 parsing, validation, and writing in Node.js or a browser.
 *
 * Both environments accept ZIP bytes, uploads, and named CSV entries. Node.js also
 * accepts paths to ZIPs and extracted directories. The browser export returns
 * `CsvBinding<never>` and the Node.js export returns `CsvBinding<string>`.
 * Use [the input guide](/library/reading) to choose a synchronous or asynchronous call.
 * Configuration errors throw immediately. File errors appear in the operation's diagnostics.
 *
 * @typeParam Rules - Header rules inferred from the configuration.
 * @param config - Version, required data files, header rules, and optional receiver snapshot.
 * @returns Reusable operations that apply the same rules to every exchange.
 * @throws RangeError for an unsupported version, unknown header rule, or disabled mandatory field.
 * @throws TypeError for malformed header rule maps or non-boolean flags.
 * @example
 * ```ts
 * import { createOneRoster } from "@nicelion/oneroster";
 *
 * const api = createOneRoster({ version: "1.2", requiredFiles: ["users.csv"] });
 *
 * async function inspectUpload(file: File) {
 *   const result = await api.parse(file);
 *   if (!result.valid) throw new Error(JSON.stringify(result.diagnostics));
 *   return result.data.files["users.csv"]?.rows.length;
 * }
 * ```
 */
export function createOneRoster<const Rules extends ValidationRules = {}>(
  config: BindingOptions & { validationRules?: Rules }
): CsvBinding<string, Rules> {
  return configure<Rules, string>(config, readPath);
}
