import { activeOn } from "./assignments.js";
import type { OperationContext } from "./scenario.js";
import { z } from "zod";
import type { AuthoredFileSet } from "@nicelion/oneroster";
import { sha256 } from "@noble/hashes/sha2";
import { bytesToHex } from "@noble/hashes/utils";
import type { Result } from "./config.js";

/** Select people with an active role on the effective date. */
export interface UserCriteria {
  /** Organization of the active assignment. */
  orgId?: string;
  /** Restrict the active assignment to a school. */
  schoolId?: string;
  /** Required role on the same assignment. */
  role?: string;
  /** Required grade among the user's grades. */
  grade?: string;
  /** Previously resolved IDs, checked in order on replay. */
  resolvedIds?: readonly string[];
}

/** Select explicit people in order or take a deterministic sample. */
export type UserSelection = UserCriteria & ({
  /** Existing user IDs, each listed once. */
  ids: readonly string[];
} | {
  /** Number of distinct eligible people. */
  count: number;
  /** Integer seed for ranking eligible IDs. */
  seed: number;
} | {
  /** Number of distinct eligible people. */
  count: number;
  /** Take the first eligible IDs in ascending UTF-16 order. */
  order: "sourcedId";
});

/** Reviewable criteria and exact ordered user IDs. */
export type ResolvedSelection = UserSelection & {
  /** People selected for the operation. */
  resolvedIds: string[];
};

function sample(ids: string[], count: number, seed: number) {
  const ranked = ids.sort().map(id => ({
    id, rank: bytesToHex(sha256(JSON.stringify(["oneroster-selection-v1", seed, id])))
  }));
  ranked.sort((a, b) => a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : 0);
  return ranked.slice(0, count).map(item => item.id);
}

const id = z.string().min(1);
const criteria = {
  orgId: id.optional(), schoolId: id.optional(), role: id.optional(),
  grade: id.optional(), resolvedIds: z.array(id).optional()
};
const explicit = z.strictObject({ ...criteria, ids: z.array(id).min(1) });
const ordered = z.strictObject({ ...criteria, count: z.int().positive(), order: z.literal("sourcedId") });
const sampled = z.strictObject({ ...criteria, count: z.int().positive(), seed: z.int() });

function error(code: string, message: string, path: string): Result<never> {
  return { valid: false, diagnostics: [{ code, severity: "error", path, message }] };
}

/** Inspect a group on a complete bulk roster without modifying the records. */
export function selectUsers(roster: AuthoredFileSet, selection: UserSelection, effectiveDate: string): Result<ResolvedSelection> {
  return resolve(roster, selection, effectiveDate);
}

type UserRow = NonNullable<AuthoredFileSet["files"]["users.csv"]>["rows"][number];
type Eligible = (user: UserRow) => boolean;

export function resolveUsers(
  context: OperationContext, selection: UserSelection, path = "users", eligible?: Eligible, roster = context.draft.roster
): string[] | undefined {
  const result = resolve(roster, selection, context.effectiveDate, eligible);
  if (!result.valid) {
    for (const issue of result.diagnostics)
      context.fail(issue.code, issue.message, issue.path ? path + "." + issue.path : path);
    return;
  }
  selection.resolvedIds = result.data.resolvedIds;
  return result.data.resolvedIds;
}

function resolve(
  roster: AuthoredFileSet, selection: UserSelection, effectiveDate: string, eligible?: Eligible
): Result<ResolvedSelection> {
  if (!z.iso.date().safeParse(effectiveDate).success)
    return error("invalid_selection", "Supply a valid effective date.", "effectiveDate");
  const schema = selection && typeof selection === "object" && "ids" in selection ? explicit
    : selection && typeof selection === "object" && "order" in selection ? ordered : sampled;
  const parsed = schema.safeParse(selection);
  if (!parsed.success) {
    const issue = parsed.error.issues[0]!;
    const path = issue.code === "unrecognized_keys" ? issue.keys[0]! : issue.path.join(".");
    return error("invalid_selection", "Supply nonempty IDs or a positive count with an integer seed or sourcedId order.", path);
  }
  const orgs = roster.files["orgs.csv"]?.rows ?? [];
  if (selection.schoolId && !orgs.some(org => org.sourcedId === selection.schoolId && org.type === "school"))
    return error("unknown_school", "Choose a school in this roster.", "schoolId");
  if (selection.orgId && !orgs.some(org => org.sourcedId === selection.orgId))
    return error("unknown_org", "Choose an organization in this roster.", "orgId");
  const members = new Set<string>();
  for (const role of roster.files["roles.csv"]?.rows ?? []) {
    if (!activeOn(role, effectiveDate)) continue;
    if (selection.orgId && role.orgSourcedId !== selection.orgId) continue;
    if (selection.schoolId && role.orgSourcedId !== selection.schoolId) continue;
    if (selection.role && role.role !== selection.role) continue;
    members.add(role.userSourcedId);
  }
  const ids = (roster.files["users.csv"]?.rows ?? [])
    .filter(user => members.has(user.sourcedId) && (!eligible || eligible(user)) &&
       (!selection.grade || user.grades?.includes(selection.grade)))
    .map(user => user.sourcedId);
  let resolvedIds: string[];
  if ("ids" in selection) {
    const candidates = new Set(ids);
    const seen = new Set<string>();
    for (const [index, userId] of selection.ids.entries()) {
      if (seen.has(userId)) return error("duplicate_user", "List each user only once.", "ids[" + index + "]");
      if (!candidates.has(userId)) return error("ineligible_user",
        "Choose an existing user with a matching active role and grade.", "ids[" + index + "]");
      seen.add(userId);
    }
    resolvedIds = [...selection.ids];
  } else {
    if (selection.count > ids.length) return { valid: false, diagnostics: [{
      code: "insufficient_candidates", severity: "error", path: "count", eligibleCount: ids.length,
      message: "Only " + ids.length + " eligible users. Reduce the count or widen the criteria."
    }] };
    resolvedIds = "order" in selection ? ids.sort().slice(0, selection.count) : sample(ids, selection.count, selection.seed);
  }
  const saved = selection.resolvedIds;
  if (saved && (saved.length !== resolvedIds.length || saved.some((value, index) => value !== resolvedIds[index])))
    return error("selection_mismatch", "Resolved users changed. Review a new selection before continuing.", "resolvedIds");
  return { valid: true, diagnostics: [], data: { ...selection, resolvedIds } };
}
