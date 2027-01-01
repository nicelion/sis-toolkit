import type { z } from "zod";
import { schemas, type SupportedFile } from "./schema.js";

type HeaderFlags<F extends SupportedFile> = {
  [K in keyof (typeof schemas)[F]["shape"]]?: K extends "status" | "dateLastModified"
    ? true
    : undefined extends z.input<(typeof schemas)[F]["shape"][K]> ? boolean : true;
};

/**
 * Per-file CSV import rules. Use exact standard header names. Only optional
 * fields accept `false`. A rule does not require the file itself to be supplied.
 *
 * @example
 * ```ts
 * import type { ValidationRules } from "@nicelion/oneroster";
 *
 * const rules = {
 *   "users.csv": {
 *     requiredHeaders: { email: true, phone: false },
 *     parseHeaders: { phone: false }
 *   }
 * } as const satisfies ValidationRules;
 * ```
 */
export type ValidationRules = {
  [F in SupportedFile]?: {
    /** Require the column even if optional headers may be missing, or allow omission with false. */
    requiredHeaders?: HeaderFlags<F>;
    /** Set false to discard this column before cell decoding and validation. Defaults to true. */
    parseHeaders?: HeaderFlags<F>;
  };
};

export interface HeaderPolicy {
  required: Map<string, boolean>;
  skipped: Set<string>;
}

export function optionalHeader(shape: Record<string, z.ZodType>, key: string) {
  return key !== "status" && key !== "dateLastModified" && shape[key]!.safeParse(undefined).success;
}

function entries(value: unknown, path: string) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError(`Expected a header rule map at ${path}.`);
  }
  return Object.entries(value);
}

export function compileRules(rules: ValidationRules = {}) {
  const policies = new Map<string, HeaderPolicy>();
  for (const [file, settings] of entries(rules, "validationRules")) {
    if (!Object.hasOwn(schemas, file)) throw new RangeError(`Unknown data file: ${file}.`);
    const shape = schemas[file as SupportedFile].shape;
    const policy: HeaderPolicy = { required: new Map(), skipped: new Set() };
    for (const [rule, flags] of entries(settings, file)) {
      if (rule !== "requiredHeaders" && rule !== "parseHeaders") {
        throw new RangeError(`Unknown rule for ${file}: ${rule}.`);
      }
      for (const [key, enabled] of entries(flags, rule)) {
        if (!Object.hasOwn(shape, key)) throw new RangeError(`Unknown header in ${file}: ${key}.`);
        if (typeof enabled !== "boolean") throw new TypeError(`Expected a boolean for ${file} ${rule}.${key}.`);
        if (!enabled && !optionalHeader(shape, key)) {
          throw new RangeError(`Cannot disable mandatory header ${key} in ${file}.`);
        }
        if (rule === "requiredHeaders") policy.required.set(key, enabled);
        else if (!enabled) policy.skipped.add(key);
      }
    }
    policies.set(file, policy);
  }
  return policies;
}
