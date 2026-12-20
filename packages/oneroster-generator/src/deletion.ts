import { repairLabels, repairMembership } from "./family-exchange.js";
import { activeOn } from "./assignments.js";
import { createOneRoster, type AuthoredFileSet } from "@nicelion/oneroster";
import { z } from "zod";
import type { RosterRow } from "./changes.js";
import { resolveConfig, type Result } from "./config.js";
import { identitySpaces, type IdReservations } from "./identity.js";
import type { OperationContext } from "./scenario.js";

/** Explicit removal from a saved roster, including required dependents. */
export interface RecordDeletion {
  /** Delete the record and retire its ID. */
  kind: "delete";
  /** Identity space of the target. */
  file: keyof IdReservations;
  /** Existing record identifier. */
  sourcedId: string;
}

/** One retired record retained for delta export. */
export interface DeletionFact {
  /** Identity space of the retired record. */
  file: keyof IdReservations;
  /** Retired ID, still reserved on this branch. */
  sourcedId: string;
  /** Final complete bulk row immediately before removal. */
  row: RosterRow;
  /** UTC timestamp of removal. */
  modifiedAt: string;
  /** Parent revision of the deleting scenario. */
  sourceRevisionId: string;
}

const schema = z.strictObject({
  kind: z.literal("delete"), file: z.enum(identitySpaces), sourcedId: z.string().min(1)
});

export function recordDeletion(context: OperationContext, file: keyof IdReservations, row: RosterRow) {
  (context.draft.deletions ??= []).push({
    file, sourcedId: row.sourcedId, row: structuredClone(row),
    modifiedAt: context.modifiedAt, sourceRevisionId: context.source.revisionId
  });
}

// Operate on a private copy. Callers validate the complete result with the CSV binding.
export function removeRecord(
  roster: AuthoredFileSet, file: keyof IdReservations, sourcedId: string,
  onRemove?: (file: keyof IdReservations, row: RosterRow) => void
): Result<void> {
  const { files } = roster;
  const target = files[file]?.rows.find(row => row.sourcedId === sourcedId);
  if (!target) return {
    valid: false, diagnostics: [{ severity: "error", code: "unknown_record", path: "sourcedId",
      message: "Choose an existing record in " + file + "." }]
  };
  const removed = new Set<RosterRow>([target]);
  if (file === "orgs.csv") {
    const orgs = files[file]!.rows;
    const org = orgs.find(row => row.sourcedId === sourcedId)!;
    if (org.type === "district") return {
      valid: false, diagnostics: [{ severity: "error", code: "district_scope", path: "sourcedId",
        message: "Keep the district in orgs.csv." }]
    };
    for (const row of orgs) {
      if (row !== org && row.parentSourcedId === sourcedId) {
        if (org.parentSourcedId) row.parentSourcedId = org.parentSourcedId;
        else delete row.parentSourcedId;
      }
    }
    for (const row of files["users.csv"]?.rows ?? []) {
      if (row.primaryOrgSourcedId === sourcedId) delete row.primaryOrgSourcedId;
    }
    for (const row of files["roles.csv"]?.rows ?? []) {
      if (row.orgSourcedId === sourcedId) removed.add(row);
    }
  }
  if (file === "users.csv") {
    repairLabels(roster, sourcedId);
    for (const row of files["roles.csv"]?.rows ?? []) {
      if (row.userSourcedId === sourcedId) removed.add(row);
    }
    for (const user of files["users.csv"]!.rows) {
      if (!removed.has(user) && user.agentSourcedIds?.includes(sourcedId)) {
        user.agentSourcedIds = user.agentSourcedIds.filter(id => id !== sourcedId);
      }
    }
  }
  if (file === "academicSessions.csv") {
    for (const row of files[file]!.rows) {
      if (!removed.has(row) && row.parentSourcedId === sourcedId) delete row.parentSourcedId;
    }
    for (const row of files["courses.csv"]?.rows ?? []) {
      if (row.schoolYearSourcedId === sourcedId) delete row.schoolYearSourcedId;
    }
    for (const row of files["classes.csv"]?.rows ?? []) {
      if (!row.termSourcedIds.includes(sourcedId)) continue;
      const terms = row.termSourcedIds.filter(id => id !== sourcedId);
      if (terms.length) row.termSourcedIds = terms;
      else removed.add(row);
    }
  }
  const courses = new Set<string>();
  for (const row of files["courses.csv"]?.rows ?? []) {
    if (file === "orgs.csv" && row.orgSourcedId === sourcedId) removed.add(row);
    if (removed.has(row)) courses.add(row.sourcedId);
  }
  const classes = new Set<string>();
  for (const row of files["classes.csv"]?.rows ?? []) {
    if (courses.has(row.courseSourcedId) || (file === "orgs.csv" && row.schoolSourcedId === sourcedId)) {
      removed.add(row);
    }
    if (removed.has(row)) classes.add(row.sourcedId);
  }
  for (const row of files["enrollments.csv"]?.rows ?? []) {
    if (classes.has(row.classSourcedId) || (file === "users.csv" && row.userSourcedId === sourcedId) ||
        (file === "orgs.csv" && row.schoolSourcedId === sourcedId)) removed.add(row);
  }
  for (const name of identitySpaces) {
    const part: { rows: readonly RosterRow[] } | undefined = files[name];
    if (!part) continue;
    const retained = part.rows.filter(row => {
      if (!removed.has(row)) return true;
      onRemove?.(name, row);
      return false;
    });
    if (!retained.length) delete files[name];
    else if (retained.length !== part.rows.length) part.rows = retained;
  }
  return { valid: true, diagnostics: [], data: undefined };
}

export function deleteRecord(context: OperationContext, operation: RecordDeletion) {
  if (!schema.safeParse(operation).success) return context.fail("invalid_operation", "Invalid record deletion.");
  const { conflicts, effectiveDate, source } = context;
  // A departure may already have ended the role in the draft. Check original eligibility.
  const activeRoles = new Map(source.roster.files["roles.csv"]?.rows
    .filter(role => activeOn(role, effectiveDate)).map(role => [role.sourcedId, role.userSourcedId]));
  const result = removeRecord(context.draft.roster, operation.file, operation.sourcedId, (file, row) => {
    const userId = file === "users.csv" ? row.sourcedId : file === "roles.csv" ? activeRoles.get(row.sourcedId) : undefined;
    if (userId) {
      const changes = conflicts.user(userId);
      if (changes.has("departure") || changes.has("advance"))
        return context.fail("operation_conflict", "Keep the selected user and active membership during progression.", "sourcedId");
      changes.add(file === "users.csv" ? "deleted" : "membership-removed");
    }
    recordDeletion(context, file, row);
  });
  if (!result.valid) {
    for (const { code, message, path } of result.diagnostics) context.fail(code, message, path);
    return;
  }
  if (operation.file === "users.csv") repairMembership(context.draft.families, operation.sourcedId);
  if (operation.file === "orgs.csv") {
    const { draft } = context;
    draft.config = { ...draft.config, schools: draft.config.schools?.filter(s => s.sourcedId !== operation.sourcedId) };
    const resolved = resolveConfig(draft.config);
    if (!resolved.valid) {
      context.diagnostics.push(...resolved.diagnostics);
      return;
    }
    draft.settings = resolved.data;
  }
  validateRepairs(context);
}

export function validateRepairs(context: OperationContext) {
  const checked = createOneRoster({ version: "1.2" }).validate(context.draft.roster);
  if (!checked.valid) {
    for (const issue of checked.diagnostics) context.diagnostics.push({ ...issue, operationIndex: context.index });
  }
}
