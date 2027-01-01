import type { ValidationRules } from "./header-rules.js";
import { scales } from "./scales.js";
import { resources } from "./resources.js";
import { gradebook } from "./gradebook.js";
import { enrollment } from "./enrollments.js";
import { academic } from "./academic.js";
import { identitySchemas } from "./identity.js";
import { z } from "zod";
import { standardFields, id, type DataFilename, type CsvManifest, type Mode } from "./common.js";
export * from "./common.js";

export const schemas = {
  ...resources,
  ...academic,
  ...gradebook,
  ...scales,
  "enrollments.csv": enrollment,
  ...identitySchemas,
  "orgs.csv": z.object({
    ...standardFields("orgs"),
    name: z.string().min(1),
    type: z.union([
      z.enum(["department", "school", "district", "local", "state", "national"]),
      z.templateLiteral(["ext:", z.string().min(1)])
    ]),
    identifier: z.string().optional(),
    parentSourcedId: id<"orgs">().optional()
  })
} satisfies Partial<Record<DataFilename, z.ZodObject>>;

export type ParsedRow = z.output<(typeof schemas)[keyof typeof schemas]>;

type ParseFlags<R, F extends PropertyKey> = F extends keyof R
  ? "parseHeaders" extends keyof NonNullable<R[F]> ? NonNullable<NonNullable<R[F]>["parseHeaders"]> : {}
  : {};

// Literal false removes a key. A dynamic boolean makes it optional until checked.
type Selected<Row, Flags> = keyof Flags extends never ? Row :
  Omit<Row, { [K in keyof Flags]-?: false extends Flags[K] ? K : never }[keyof Flags]> &
  Partial<Pick<Row, { [K in keyof Flags]-?: boolean extends Flags[K] ? K : never }[keyof Flags] & keyof Row>>;

type Metadata = { [key: `metadata.${string}`]: string | undefined };

/**
 * Validated manifest and filename-keyed records returned by a successful parse.
 *
 * @typeParam Rules - Header rules inferred from the binding. Fields disabled by
 * `parseHeaders` are omitted, including list fields.
 *
 * @remarks
 * Only supplied files are present. Each file contains an effective mode and typed rows.
 * Use [typed records](/library/records) for joins. A successful result can still have
 * warnings about external delta references or a mismatched manifest hint.
 *
 * @example
 * ```ts
 * import type { ParsedFileSet } from "@nicelion/oneroster";
 *
 * type User = NonNullable<ParsedFileSet["files"]["users.csv"]>["rows"][number];
 *
 * function firstUser(set: ParsedFileSet): User | undefined {
 *   return set.files["users.csv"]?.rows[0];
 * }
 * ```
 */
export type ParsedFileSet<Rules extends ValidationRules = {}> = {
  /** Original version, source, and file declarations from the upload. */
  manifest: CsvManifest;
  /** Ordered CSV preview, including the manifest. Present only with `includeCsv: true`. */
  csv?: {
    /** Original filename, such as `users.csv`. */
    name: string;
    /** Column names in file order, including trailing metadata. */
    headers: string[];
    /** Data rows without the header. Blanks stay empty strings and each list occupies one cell. */
    rows: string[][];
  }[];
  /**
   * Each filename determines the row type. IDs carry record-kind brands, blank optional
   * scalars become `undefined`, and blank lists become empty arrays. Access vendor fields
   * by their literal key, such as `row["metadata.campus"]`.
   */
  files: {
    [F in keyof typeof schemas]?: {
      /** Effective processing mode determined from the rows. */
      mode: Mode;
      /** Decoded records in input order, including any metadata columns. */
      rows: (Selected<z.output<(typeof schemas)[F]>, ParseFlags<Rules, F>> & Metadata)[];
    };
  };
};

export type SupportedFile = keyof typeof schemas;
export const references: Record<SupportedFile, Record<string, DataFilename>> = {
  "classResources.csv": { classSourcedId: "classes.csv", resourceSourcedId: "resources.csv" },
  "courseResources.csv": { courseSourcedId: "courses.csv", resourceSourcedId: "resources.csv" },
  "userResources.csv": {
    userSourcedId: "users.csv",
    orgSourcedId: "orgs.csv",
    classSourcedId: "classes.csv",
    resourceSourcedId: "resources.csv"
  },
  "resources.csv": {},
  "enrollments.csv": {
    classSourcedId: "classes.csv",
    schoolSourcedId: "orgs.csv",
    userSourcedId: "users.csv"
  },
  "academicSessions.csv": { parentSourcedId: "academicSessions.csv" },
  "courses.csv": {
    schoolYearSourcedId: "academicSessions.csv",
    orgSourcedId: "orgs.csv"
  },
  "classes.csv": {
    courseSourcedId: "courses.csv",
    schoolSourcedId: "orgs.csv",
    termSourcedIds: "academicSessions.csv"
  },
  "scoreScales.csv": {
    orgSourcedId: "orgs.csv",
    courseSourcedId: "courses.csv",
    classSourcedId: "classes.csv"
  },
  "lineItemScoreScales.csv": { lineItemSourcedId: "lineItems.csv", scoreScaleSourcedId: "scoreScales.csv" },
  "resultScoreScales.csv": { resultSourcedId: "results.csv", scoreScaleSourcedId: "scoreScales.csv" },
  "lineItemLearningObjectiveIds.csv": { lineItemSourcedId: "lineItems.csv" },
  "resultLearningObjectiveIds.csv": { resultSourcedId: "results.csv" },
  "categories.csv": {},
  "lineItems.csv": {
    classSourcedId: "classes.csv",
    categorySourcedId: "categories.csv",
    academicSessionSourcedId: "academicSessions.csv",
    schoolSourcedId: "orgs.csv"
  },
  "results.csv": {
    lineItemSourcedId: "lineItems.csv",
    studentSourcedId: "users.csv",
    classSourcedId: "classes.csv"
  },
  "users.csv": { agentSourcedIds: "users.csv", primaryOrgSourcedId: "orgs.csv" },
  "roles.csv": {
    userSourcedId: "users.csv",
    orgSourcedId: "orgs.csv",
    userProfileSourcedId: "userProfiles.csv"
  },
  "userProfiles.csv": { userSourcedId: "users.csv" },
  "demographics.csv": { sourcedId: "users.csv" },
  "orgs.csv": { parentSourcedId: "orgs.csv" }
};

/**
 * Input records for `validate` or `write`, using ordinary strings for IDs and dates.
 *
 * Each supplied file needs a mode and at least one row. Use arrays for list fields,
 * booleans for flags, and numbers for scores. Omit optional values or use `undefined`.
 * Put vendor text in `metadata.*` properties. See [writing files](/library/writing)
 * for an exchange with linked users, roles, and schools.
 *
 * @example
 * ```ts
 * import type { AuthoredFileSet } from "@nicelion/oneroster";
 *
 * const school: AuthoredFileSet = {
 *   files: {
 *     "orgs.csv": {
 *       mode: "bulk",
 *       rows: [{ sourcedId: "001", type: "school", name: "East" }]
 *     }
 *   }
 * };
 * ```
 */
export type AuthoredFileSet = {
  /** Optional source name and code. The writer derives versions and declarations from the output. */
  manifest?: Pick<CsvManifest, "source.systemName" | "source.systemCode">;
  /**
   * Files to emit. Omit unchanged files in a delta. An empty object produces a manifest
   * alone if the configuration permits it. Each file's mode must agree with its rows.
   */
  files: {
    [F in SupportedFile]?: {
      /** Mode to declare in the manifest for this file. */
      mode: Mode;
      /** One or more input records in the order they should appear in the CSV. */
      rows: readonly (z.input<(typeof schemas)[F]> & Metadata)[];
    };
  };
};
