import { z } from "zod";

export const kinds = [
  "academicSessions",
  "categories",
  "classes",
  "classResources",
  "courses",
  "courseResources",
  "demographics",
  "enrollments",
  "lineItemLearningObjectiveIds",
  "lineItems",
  "lineItemScoreScales",
  "orgs",
  "resources",
  "resultLearningObjectiveIds",
  "results",
  "resultScoreScales",
  "roles",
  "scoreScales",
  "userProfiles",
  "userResources",
  "users"
] as const;
/**
 * Record kind used by {@link RecordId} and manifest declarations.
 *
 * Use the exact stem of a [supported filename](/library/files), preserving case.
 * For example, `academicSessions.csv` corresponds to `"academicSessions"`.
 *
 * @example
 * ```ts
 * import type { Kind, DataFilename } from "@nicelion/oneroster";
 *
 * function filename(kind: Kind): DataFilename {
 *   return `${kind}.csv`;
 * }
 * console.log(filename("roles")); // roles.csv
 * ```
 */
export type Kind = (typeof kinds)[number];
/**
 * Case-sensitive filename for one of the 21 supported data files.
 *
 * Use it to index the `files` object or configure `requiredFiles`. The manifest
 * is handled separately. The [file reference](/library/files) lists all names.
 *
 * @example
 * ```ts
 * import type { DataFilename, ParsedFileSet } from "@nicelion/oneroster";
 *
 * function rowCount(set: ParsedFileSet, file: DataFilename) {
 *   return set.files[file]?.rows.length; // undefined when omitted
 * }
 * ```
 */
export type DataFilename = `${Kind}.csv`;
/**
 * Processing mode shared by all rows in one data file.
 *
 * - `bulk` describes the complete set for the file. Omit both processing fields.
 *   References must resolve within the exchange.
 * - `delta` carries changes. Supply `status` (`active` or `tobedeleted`) and a UTC
 *   `dateLastModified` with milliseconds, such as `2026-09-01T12:00:00.000Z`.
 *
 * Files in an exchange can use different modes. The manifest value `absent`
 * means there is no file to process. See [delta checks](/library/deltas).
 *
 * @example
 * ```ts
 * import type { Mode, ParsedFileSet } from "@nicelion/oneroster";
 *
 * function userMode(set: ParsedFileSet): Mode | undefined {
 *   return set.files["users.csv"]?.mode;
 * }
 * ```
 */
export type Mode = "bulk" | "delta";
/**
 * Original version, publisher, and file declarations read from `manifest.csv`.
 *
 * Each `file.<kind>` property is `bulk`, `delta`, or `absent`. A `mode_mismatch`
 * warning means valid rows disagree with the declared hint. Use the effective mode
 * on the parsed file when processing it. The writer regenerates these declarations.
 *
 * @example
 * ```ts
 * import type { CsvManifest, Kind } from "@nicelion/oneroster";
 *
 * function declaredMode(manifest: CsvManifest, kind: Kind) {
 *   return manifest[`file.${kind}`];
 * }
 * ```
 */
export type CsvManifest = {
  /** Version of the manifest format. */
  "manifest.version": "1.0";
  /** Exchange version used by CSV Binding 1.2.1. */
  "oneroster.version": "1.2";
  /** Optional display name of the publishing system. */
  "source.systemName"?: string;
  /** Optional code the publisher uses to identify its system. */
  "source.systemCode"?: string;
} & Record<`file.${Kind}`, Mode | "absent">;

/**
 * A sourced ID or reference that TypeScript associates with a record kind.
 *
 * IDs remain strings at runtime and preserve leading zeroes. The parser validates
 * 1–255 ASCII letters, digits, or characters from `._/@-`. Author ordinary strings
 * and use the branded values from a successful parse. The brand has no runtime property.
 *
 * @typeParam K - Target kind. A role's `userSourcedId` and a user's `sourcedId` both use `"users"`.
 * @example
 * ```ts
 * import type { ParsedFileSet, RecordId } from "@nicelion/oneroster";
 *
 * function userNames(set: ParsedFileSet) {
 *   const names = new Map<RecordId<"users">, string>();
 *   for (const user of set.files["users.csv"]?.rows ?? []) {
 *     names.set(user.sourcedId, user.username);
 *   }
 *   return names;
 * }
 * ```
 */
export type RecordId<K extends Kind> = string & {
  /** Compile-time marker for the target kind. Never read this property at runtime. */
  readonly __record: K;
};
export const id = <K extends Kind>() =>
  z
    .string()
    .regex(/^[a-zA-Z0-9._/@-]{1,255}$/)
    .transform((value) => value as RecordId<K>);

export function standardFields<K extends Kind>(kind: K) {
  return {
    sourcedId: id<K>(),
    status: z.enum(["active", "tobedeleted"]).optional(),
    dateLastModified: z.iso.datetime({ precision: 3 }).brand<"Timestamp">().optional()
  };
}

export const extension = z.templateLiteral(["ext:", z.string()]).refine((value) => value.length > 4);
export const date = z.iso.date().brand<"Date">();

export const stringList = z.array(z.string().regex(/^[^,\r\ud800-\udfff]+$/u)).default([]);
