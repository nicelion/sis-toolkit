import { activeEnrollment, activeOn, classTerms, endAssignment } from "./assignments.js";
import { z } from "zod";
import type { OperationContext } from "./scenario.js";
import { resolveUsers, type UserSelection } from "./selection.js";

/** Advance selected active students by one grade. */
export interface GradeAdvancement {
  /** Grade advancement operation. */
  kind: "advance-grade";
  /** Student IDs or sampling criteria. */
  users: UserSelection;
  /** Ordered district grades, defaulting to settings.defaults.grades. */
  gradeOrder?: readonly string[];
}

/** Explicitly graduate students in the terminal district grade. */
export interface Graduation extends Omit<GradeAdvancement, "kind"> {
  /** Graduation ends active assignments and disables access. */
  kind: "graduation";
}

/** End all active assignments and disable access for selected people. */
export interface DistrictDeparture {
  /** District departure operation. */
  kind: "departure";
  /** Individual IDs or a seeded group. */
  users: UserSelection;
}

function depart(context: OperationContext, ids: string[]) {
  const { draft: { roster }, effectiveDate } = context;
  for (const id of ids) {
    if (context.conflicts.blocksDeparture(id))
      return context.fail("operation_conflict", "Cannot combine departure with another assignment or access change.", "users");
    context.conflicts.user(id).add("departure");
  }
  const departing = new Set(ids);
  const terms = classTerms(roster);
  for (const user of roster.files["users.csv"]?.rows ?? [])
    if (departing.has(user.sourcedId)) user.enabledUser = false;
  for (const role of roster.files["roles.csv"]?.rows ?? [])
    if (departing.has(role.userSourcedId) && activeOn(role, effectiveDate)) endAssignment(context, role);
  for (const row of roster.files["enrollments.csv"]?.rows ?? [])
    if (departing.has(row.userSourcedId) && activeEnrollment(row, effectiveDate, terms)) endAssignment(context, row);
}

const orderedGrades = z.array(z.string().regex(/^\S(?:.*\S)?$/)).min(1).refine(grades => {
  if (new Set(grades).size !== grades.length) return false;
  const numbers = grades.filter(grade => /^\d+$/.test(grade)).map(Number);
  return numbers.every((grade, index) => index === 0 || grade > numbers[index - 1]!);
});
const step = z.strictObject({ kind: z.string(), users: z.looseObject({}), gradeOrder: z.unknown().optional() });

/** Preview advancement in the supplied grade order. Missing, unknown or final grades cannot advance. */
export function nextGrades(current: readonly string[], order: readonly string[]): string[] | undefined {
  const next: string[] = [];
  for (const grade of current) {
    const index = order.indexOf(grade);
    if (index < 0 || index + 1 === order.length) return undefined;
    next.push(order[index + 1]!);
  }
  return next.length ? next : undefined;
}

export function progress(context: OperationContext, operation: GradeAdvancement | Graduation | DistrictDeparture) {
  const { draft, fail } = context;
  if (!step.safeParse(operation).success) return fail("invalid_operation", "Supply a user selection.");
  if (operation.kind === "departure") {
    if ("gradeOrder" in operation) return fail("invalid_operation", "Departures take no grade order.", "gradeOrder");
    // Resolve on the original memberships so a transfer cannot silently change a seeded departure.
    const ids = resolveUsers(context, operation.users, "users", undefined, context.source.roster);
    if (ids) depart(context, ids);
    return;
  }
  const grades = operation.gradeOrder === undefined ? draft.settings.defaults.grades : operation.gradeOrder;
  if (!orderedGrades.safeParse(grades).success)
    return fail("invalid_grade_order", "Supply distinct grades in ascending order.", "gradeOrder");
  if (operation.users.role !== undefined && operation.users.role !== "student")
    return fail("invalid_selection", "Choose a student membership.", "users.role");
  const selection = { ...operation.users, role: "student" };
  const terminal = grades.at(-1)!;
  const ids = resolveUsers(context, selection, "users", user =>
    operation.kind === "graduation" ? !!user.grades?.includes(terminal)
      : "ids" in selection || !!nextGrades(user.grades ?? [], grades), context.source.roster);
  if (!ids) return;
  operation.users.resolvedIds = ids;
  const users = new Map(draft.roster.files["users.csv"]?.rows.map(row => [row.sourcedId, row]));
  for (const [index, id] of ids.entries()) {
    const user = users.get(id);
    const path = ("ids" in selection ? "users.ids[" : "users.resolvedIds[") + index + "]";
    const changes = context.conflicts.user(id);
    if (!user || changes.has("advance") || changes.has("departure") || changes.has("membership-removed"))
      return fail("operation_conflict", "Choose one progression or departure per user.", path);
    if (!user.grades?.length || user.grades.some(grade => !grades.includes(grade)))
      return fail("unknown_grade", "Include each current grade in the district grade order.", path);
    if (operation.kind === "graduation") continue;
    if (user.grades.includes(terminal))
      return fail("graduation_required", "Terminal grade requires an explicit Graduation choice.", path);
    changes.add("advance");
    user.grades = nextGrades(user.grades, grades)!;
  }
  if (operation.kind === "graduation") depart(context, ids);
}
