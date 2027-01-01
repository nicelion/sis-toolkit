import { ResultChecks } from "./gradebook.js";
import { IdentityChecks } from "./identity.js";
import { EnrollmentChecks } from "./enrollments.js";
import { requiredTargetType, withoutSubjectPairing } from "./academic.js";
import { metadataKey, invalidText } from "./csv.js";
import type { Issue, Report } from "./diagnostics.js";
import { references, schemas, type DataFilename, type Mode, type SupportedFile } from "./schema.js";

/**
 * Known receiver records used to resolve external delta references.
 *
 * Supply a parsed or authored roster, or just the IDs by filename. The binding
 * indexes these IDs at configuration time. Create a new binding after the receiver changes.
 * Only the IDs are checked. Supply the actual rows in the exchange to check properties
 * such as a school's type or the dates of a term. Bulk references must still resolve
 * inside the exchange.
 *
 * @example
 * ```ts
 * import { createOneRoster, type ReceiverSnapshot } from "@nicelion/oneroster";
 *
 * const snapshot: ReceiverSnapshot = {
 *   files: { "orgs.csv": { rows: [{ sourcedId: "001" }] } }
 * };
 * const api = createOneRoster({ version: "1.2", receiverSnapshot: snapshot });
 * const check = api.validate({
 *   files: {
 *     "orgs.csv": {
 *       mode: "delta",
 *       rows: [{
 *         sourcedId: "002", name: "East", type: "school", parentSourcedId: "001",
 *         status: "active", dateLastModified: "2026-09-01T12:00:00.000Z"
 *       }]
 *     }
 *   }
 * });
 * console.log(check.referenceCheck, check.valid); // receiver true
 * ```
 */
export interface ReceiverSnapshot {
  /** Each row needs only a `sourcedId`. An empty object means the receiver holds no targets. */
  files: Partial<Record<DataFilename, {
    /** Records the receiver currently holds for this filename. */
    rows: readonly {
      /** Target ID as stored by the receiver, including any leading zeroes. */
      sourcedId: string;
    }[];
  }>>;
}

export function indexSnapshot(snapshot: ReceiverSnapshot) {
  const ids = new Map<string, Set<string>>();
  for (const [name, file] of Object.entries(snapshot.files)) {
    if (file) ids.set(name, new Set(file.rows.map((row) => row.sourcedId)));
  }
  return ids;
}

interface Reference {
  id: string;
  target: DataFilename;
  targetType?: string;
  mode: Mode;
  record: number;
  field: string;
  issue: Issue;
}

export class Records {
  private enrollments = new EnrollmentChecks();
  private ids = new Map<DataFilename, Map<string, string | undefined>>();
  private identity = new IdentityChecks();
  private results = new ResultChecks();
  private references: Reference[] = [];

  constructor(private report: Report) {}

  read(
    name: SupportedFile,
    input: { record: number; values: Record<string, unknown> }[],
    skipped?: ReadonlySet<string>
  ) {
    const issue = this.report.file(name);
    const schema = (name === "classes.csv" || name === "courses.csv") &&
      (skipped?.has("subjects") || skipped?.has("subjectCodes"))
      ? withoutSubjectPairing(name)
      : schemas[name];
    const ids = new Map<string, string | undefined>();
    this.ids.set(name, ids);
    const rows = [];
    const vendorResources = new Set<string>();
    let mode: Mode | undefined;
    for (const { record, values } of input) {
      for (const [key, value] of Object.entries(values)) {
        if (metadataKey.test(key)) {
          if (value !== undefined && typeof value !== "string")
            issue("invalid_field", "Metadata must be text.", record, key);
        } else if (!Object.hasOwn(schemas[name].shape, key)) {
          issue("unknown_field", "Unexpected column.", record);
        }
        if (invalidText.test(key) || (typeof value === "string" && invalidText.test(value))) {
          issue("invalid_character", "Expected Unicode text without carriage returns.", record);
        }
      }
      const result = schema.safeParse(values);
      if (!result.success) {
        for (const error of result.error.issues) {
          issue("invalid_field", "Invalid or missing field.", record, error.path[0]?.toString());
        }
      }
      const { status, dateLastModified } = values;
      const id = result.success
        ? result.data.sourcedId
        : schemas[name].shape.sourcedId.safeParse(values.sourcedId).data;
      if (id) {
        if (ids.has(id)) issue("duplicate_id", "Repeated sourcedId.", record, "sourcedId");
        ids.set(id, typeof values.type === "string" ? values.type : undefined);
      }
      if (!!status !== !!dateLastModified) {
        issue(
          "incomplete_mode",
          "Status and modification timestamp must be supplied together.",
          record,
          status ? "dateLastModified" : "status"
        );
        continue;
      }
      const effective = status ? "delta" : "bulk";
      mode ??= effective;
      if (mode !== effective) issue("mixed_modes", "All records must use the same mode.", record, "status");

      if (!result.success) continue;
      const { sourcedId } = result.data;
      const metadata = Object.fromEntries(Object.entries(values).filter(([key]) => metadataKey.test(key)));
      const row = { ...result.data, ...metadata };
      // Zod supplies empty arrays for omitted list inputs. Drop those defaults only in the output.
      if (skipped?.size) {
        const selected = { ...row };
        for (const key of skipped) Reflect.deleteProperty(selected, key);
        rows.push(selected);
      } else {
        rows.push(row);
      }
      if ("vendorResourceId" in row && row.vendorId && status !== "tobedeleted") {
        const key = JSON.stringify([row.vendorId, row.vendorResourceId]);
        if (vendorResources.has(key))
          issue("duplicate_id", "Repeated resource identifier for this vendor.", record, "vendorResourceId");
        vendorResources.add(key);
      }
      if ("termSourcedIds" in row) this.enrollments.classes.set(sourcedId, row.termSourcedIds);
      if ("schoolYear" in row) this.enrollments.terms.set(sourcedId, row);
      if ("classSourcedId" in row && "role" in row) this.enrollments.rows.push({ row, record });
      this.identity.add(row, record, issue);
      this.results.add(row, record);
      for (const [field, target] of Object.entries(references[name])) {
        const value = (row as Record<string, unknown>)[field];
        for (const id of Array.isArray(value) ? value : [value]) {
          if (typeof id === "string")
            this.references.push({
              id,
              target,
              targetType: requiredTargetType(name, field),
              mode: effective,
              record,
              field,
              issue
            });
        }
      }
    }
    return { rows, mode: mode ?? "bulk" };
  }

  resolve(receiver?: ReturnType<typeof indexSnapshot>) {
    this.results.resolve(this.report.file("results.csv"));
    this.identity.resolve(this.report);
    this.enrollments.resolve(this.report.file("enrollments.csv"));
    for (const { id, target, targetType, mode, record, field, issue } of this.references) {
      const targets = this.ids.get(target);
      if (targets?.has(id)) {
        if (field === "studentSourcedId" && mode === "bulk" && !this.identity.students.has(id))
          issue("invalid_reference_type", "Expected a user with a student role.", record, field);
        if (targetType && targets.get(id) !== targetType)
          issue("invalid_reference_type", `Expected a ${targetType} in ${target}.`, record, field);
        continue;
      }
      if (mode === "delta" && receiver?.get(target)?.has(id)) continue;
      if (mode === "bulk" || receiver) {
        issue("missing_reference", `Missing target in ${target}.`, record, field);
      } else {
        issue("unresolved_reference", `External reference to ${target}.`, record, field, "warning");
      }
    }
  }
}
