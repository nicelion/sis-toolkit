import { changeFamily, type FamilyChange } from "./family-changes.js";
import { reconcileFamilyRoles, type RoleResolution } from "./family-roles.js";
import { writeFamilyMetadata } from "./family-exchange.js";
import { Conflicts } from "./conflicts.js";
import { changeIdentity, type EmailChange, type UsernameChange, type UserIdReplacement } from "./user-identity.js";
import { progress, type GradeAdvancement, type Graduation, type DistrictDeparture } from "./progression.js";
import { changeStaffRole, type StaffRoleChange } from "./staff-role.js";
import { addSchool, References, type SchoolCreation } from "./references.js";
import { transferStudent, changeEnrollment, placeInClasses, type ClassPlacement, type ClassEnrollmentChange, type SchoolTransfer } from "./placements.js";
import { addSchoolYear, copySchedule, type CopyClassSchedule, type CreateSchoolYear } from "./schedule.js";
import { appendArrivals, type CreationOperation } from "./creation.js";
import { deleteRecord, type RecordDeletion } from "./deletion.js";
import { resolveUsers, type UserSelection } from "./selection.js";
import { updateSettings, type SettingsChange } from "./settings.js";
import { z } from "zod";
import type { DataFilename } from "@nicelion/oneroster";
import { compareRosters, type ChangeCounts, type RecordChange } from "./changes.js";
import type { GeneratorDiagnostic, Result } from "./config.js";
import { IdError, IdAllocator, identitySpaces, type IdReservations } from "./identity.js";
import { childSnapshot, validateSnapshot, type Snapshot } from "./snapshot.js";

/** Change access without changing roles or enrollments. */
export interface AccessChange {
  /** Access-only operation. */
  kind: "access";
  /** Existing user sourced ID. */
  userId: string;
  /** Requested access setting. */
  enabledUser: "true" | "false";
}

/** Change access for a group with active memberships. */
export interface GroupAccessChange {
  /** Access-only operation. */
  kind: "access";
  /** Explicit IDs or sampling criteria. */
  users: UserSelection;
  /** Requested access setting. */
  enabledUser: "true" | "false";
}

/** A serializable step within a roster scenario. */
export type Operation = FamilyChange | EmailChange | UsernameChange | UserIdReplacement | GradeAdvancement | Graduation | DistrictDeparture | StaffRoleChange | SchoolCreation | CreationOperation | CreateSchoolYear | CopyClassSchedule | AccessChange | GroupAccessChange | SettingsChange | SchoolTransfer | ClassPlacement | ClassEnrollmentChange | RecordDeletion;

/** An ordered, atomic batch against one district revision. */
export interface Scenario {
  /** Inclusive date on which the changes take effect. */
  effectiveDate: string;
  /** UTC timestamp including milliseconds for changed records. */
  modifiedAt: string;
  /** At least one step, applied in order. */
  operations: readonly Operation[];
}

/** Reviewable proposal for a single child revision. */
export interface Preview {
  /** Number of the starting revision on its branch. */
  sourceRevision: number;
  /** Content identity of the starting snapshot. */
  sourceRevisionId: string;
  /** Submitted scenario retained for replay at commit. */
  scenario: Scenario;
  /** Proposed immutable child revision. */
  snapshot: Snapshot;
  /** Operations with selections and references resolved in order. */
  resolvedOperations: Operation[];
  /** Newly reserved IDs by operation index and filename. */
  createdIds: IdReservations[];
  /** All affected rows with previous and proposed values. */
  changes: RecordChange[];
  /** Counts for every file present in either revision. */
  summary: Partial<Record<DataFilename, ChangeCounts>>;
}

export interface OperationContext {
  source: Snapshot;
  draft: { -readonly [K in keyof Snapshot]: Snapshot[K] };
  ids: IdAllocator;
  references: References;
  effectiveDate: string;
  modifiedAt: string;
  index: number;
  diagnostics: GeneratorDiagnostic[];
  conflicts: Conflicts;
  provisionalRoles: Set<string>;
  roleResolutions: RoleResolution[];
  calendar: { yearId?: string };
  fail(code: string, message: string, path?: string): void;
}

export const scenarioEnvelope = z.strictObject({
  effectiveDate: z.iso.date(),
  modifiedAt: z.iso.datetime({ precision: 3 }),
  operations: z.array(z.looseObject({ kind: z.string() })).min(1)
});
const access = z.strictObject({
  kind: z.literal("access"), userId: z.string().min(1), enabledUser: z.enum(["true", "false"])
});

const groupAccess = access.omit({ userId: true }).extend({ users: z.unknown() });

function execute(context: OperationContext, operation: Operation) {
  switch (operation.kind) {
    case "change-surname":
    case "link-sibling":
    case "remove-family-link":
    case "set-family-link": return changeFamily(context, operation);
    case "replace-user-id":
    case "change-email":
    case "change-username": return changeIdentity(context, operation);
    case "graduation":
    case "departure":
    case "advance-grade": return progress(context, operation);
    case "staff-role-change": return changeStaffRole(context, operation);
    case "create-school": return addSchool(context, operation);
    case "class-placement": return placeInClasses(context, operation);
    case "class-enrollment-change": return changeEnrollment(context, operation);
    case "school-transfer": return transferStudent(context, operation);
    case "copy-class-schedule": return copySchedule(context, operation);
    case "create-school-year": return addSchoolYear(context, operation);
    case "arrival": {
      const school = context.references.resolve(context, operation.school, "school", "school");
      if (school === undefined) return;
      operation.school = school;
      const result = appendArrivals(context.draft, operation, context.ids, context.effectiveDate, context.provisionalRoles);
      for (const diagnostic of result.diagnostics) {
        const path = "operations[" + context.index + "]" + (diagnostic.path ? "." + diagnostic.path : "");
        context.diagnostics.push({ ...diagnostic, operationIndex: context.index, path });
      }
      if (result.valid) {
        context.draft.roster = result.data.roster;
        if (result.data.families) context.draft.families = result.data.families;
      }
      return;
    }
    case "delete": return deleteRecord(context, operation);
    case "settings": return updateSettings(context, operation);
    case "access": {
      const schema = "users" in operation ? groupAccess : access;
      if (!schema.safeParse(operation).success) return context.fail("invalid_operation", "Invalid access change.");
      const enabled = operation.enabledUser === "true";
      const ids = "users" in operation
        ? resolveUsers(context, operation.users, "users", user =>
          "ids" in operation.users || user.enabledUser !== enabled)
        : [operation.userId];
      if (!ids) return;
      const users = new Map(context.draft.roster.files["users.csv"]?.rows.map(row => [row.sourcedId, row]));
      for (const [index, id] of ids.entries()) {
        const path = "users" in operation
          ? ("ids" in operation.users ? "users.ids[" : "users.resolvedIds[") + index + "]"
          : "userId";
        const changes = context.conflicts.user(id);
        if (enabled && changes.has("departure"))
          return context.fail("operation_conflict", "Cannot enable access on departure.", path);
        if (enabled) changes.add("enable");
        if (changes.has("access")) return context.fail("operation_conflict", "Choose only one Access-only change per person.", path);
        changes.add("access");
        const user = users.get(id);
        if (!user) return context.fail("unknown_user", "Choose a user from this roster.", "userId");
        if (user.enabledUser === enabled) return context.fail("access_unchanged", `User already has access ${enabled ? "enabled" : "disabled"}.`, path);
        user.enabledUser = enabled;
      }
      return;
    }
    default: context.fail("invalid_operation", "Unsupported scenario operation.", "kind");
  }
}

/** Preview an ordered scenario without consuming IDs or advancing a session. */
export function applyScenario(input: Snapshot, scenario: Scenario): Result<Preview> {
  const checked = validateSnapshot(input);
  if (!checked.valid) return checked;
  const source = checked.data;
  const parsed = scenarioEnvelope.safeParse(scenario);
  if (!parsed.success) return { valid: false, diagnostics: parsed.error.issues.map(issue => ({
    severity: "error", code: "invalid_scenario", message: "Supply valid dates and ordered operations.",
    path: issue.path.join("."), operationIndex: typeof issue.path[1] === "number" ? issue.path[1] : undefined
  })) };
  const { effectiveDate, modifiedAt } = scenario;
  for (const key of ["effectiveDate", "modifiedAt"] as const) {
    if (source[key] && scenario[key] < source[key]) return { valid: false, diagnostics: [{
      severity: "error", code: "earlier_scenario", message: "Scenario dates cannot precede the source.", path: key
    }] };
  }
  const draft = structuredClone(source) as OperationContext["draft"];
  const ids = new IdAllocator(source.reservations);
  const diagnostics: GeneratorDiagnostic[] = [];
  const references = new References();
  const calendar = {};
  const roleResolutions: RoleResolution[] = [];
  const provisionalRoles = new Set<string>();
  const conflicts = new Conflicts();
  const resolvedOperations = scenario.operations.map(operation => structuredClone(operation));
  const createdIds: IdReservations[] = [];
  resolvedOperations.forEach((operation, index) => {
    const fail = (code: string, message: string, path?: string) => {
      diagnostics.push({ severity: "error", code, message, operationIndex: index,
        path: "operations[" + index + "]" + (path ? "." + path : "") });
    };
    try {
      const context = { source, draft, ids, references, effectiveDate, modifiedAt, index, diagnostics, conflicts, provisionalRoles, roleResolutions, calendar, fail };
      execute(context, operation);
      if (index === resolvedOperations.length - 1 && !diagnostics.some(item => item.severity === "error"))
        reconcileFamilyRoles(context);
    } catch (error) {
      if (!(error instanceof IdError)) throw error;
      diagnostics.push({ ...error.diagnostic, operationIndex: index });
    }
    const reservations = ids.snapshot();
    const created: IdReservations = {};
    for (const file of identitySpaces) {
      const added = reservations[file]?.slice(draft.reservations[file]?.length ?? 0);
      if (added?.length) created[file] = added;
    }
    createdIds.push(created);
    draft.reservations = reservations;
  });
  if (diagnostics.some(item => item.severity === "error")) return { valid: false, diagnostics };
  writeFamilyMetadata(draft.roster, draft.families ?? [], draft.settings.families?.metadata);
  const { changes, summary } = compareRosters(source.roster, draft.roster);
  const proposed = childSnapshot(source, draft, scenario, changes);
  if (!proposed.valid) return proposed;
  return { valid: true, diagnostics: diagnostics.concat(proposed.diagnostics), data: {
    sourceRevision: source.revision, sourceRevisionId: source.revisionId,
    scenario: structuredClone(scenario), snapshot: proposed.data, resolvedOperations, createdIds, changes, summary
  } };
}
