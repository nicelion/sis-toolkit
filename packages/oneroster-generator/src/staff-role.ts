import { z } from "zod";
import { activeOn, activeEnrollment, addRole, classTerms, endAssignment } from "./assignments.js";
import { enrollmentRoles, type StaffInput } from "./creation.js";
import type { OperationContext } from "./scenario.js";

/** Replace a staff membership in its original organization. */
export interface StaffRoleChange {
  /** Staff role operation. */
  kind: "staff-role-change";
  /** Existing staff user. */
  userId: string;
  /** Active school or district staff role. */
  sourceRoleId: string;
  /** Different role for the remaining membership period. */
  replacementRole: StaffInput["role"];
  /** One explicit decision per active teaching enrollment across the user's schools. */
  teachingAssignments: readonly {
    /** Active teacher enrollment sourced ID. */
    enrollmentId: string;
    /** End on the effective date or retain the assignment unchanged. */
    action: "end" | "continue";
  }[];
}

const id = z.string().min(1);
const staffChange = z.strictObject({
  kind: z.literal("staff-role-change"), userId: id, sourceRoleId: id, replacementRole: id,
  teachingAssignments: z.array(z.strictObject({ enrollmentId: id, action: z.enum(["end", "continue"]) }))
});

export function changeStaffRole(context: OperationContext, operation: StaffRoleChange) {
  const { draft: { roster }, effectiveDate: date, conflicts, fail } = context;
  if (!staffChange.safeParse(operation).success) return fail("invalid_operation", "Invalid Staff role change.");
  const { sourceRoleId, userId, replacementRole, teachingAssignments } = operation;
  if (conflicts.assignments.has(`staff-role-change:${sourceRoleId}`) || conflicts.assignments.has(`placement-role:${sourceRoleId}`) ||
      conflicts.user(userId).has("departure"))
    return fail("operation_conflict", "Choose one role change without a departure or placement using the ending role.", "sourceRoleId");
  conflicts.assignments.add(`staff-role-change:${sourceRoleId}`);
  conflicts.user(userId).add("staff-change");
  const roles = roster.files["roles.csv"]?.rows ?? [];
  const source = roles.find(row => row.sourcedId === sourceRoleId && row.userSourcedId === userId);
  const org = roster.files["orgs.csv"]?.rows.find(row => row.sourcedId === source?.orgSourcedId);
  if (!source || !Object.hasOwn(enrollmentRoles, source.role) || !activeOn(source, date) ||
      (org?.type !== "school" && org?.type !== "district"))
    return fail("inactive_membership", "Choose an active Staff role for this user on the Effective date.", "sourceRoleId");

  if (!Object.hasOwn(enrollmentRoles, replacementRole) || replacementRole === source.role)
    return fail("invalid_staff_role", "Choose a different Staff role as the replacement.", "replacementRole");
  if (roles.some(row => row.userSourcedId === userId && row.orgSourcedId === source.orgSourcedId &&
      row.role === replacementRole && (!row.endDate || date < row.endDate) &&
      (!source.endDate || !row.beginDate || row.beginDate < source.endDate)))
    return fail("duplicate_membership", "This staff member already has the replacement role during that period.", "replacementRole");

  const terms = classTerms(roster);
  const active = roster.files["enrollments.csv"]?.rows.filter(row =>
    row.userSourcedId === userId && row.role === "teacher" && activeEnrollment(row, date, terms)) ?? [];
  const choices = new Map(teachingAssignments.map(choice => [choice.enrollmentId, choice.action]));
  if (choices.size !== teachingAssignments.length || choices.size !== active.length ||
      active.some(row => !choices.has(row.sourcedId)))
    return fail("invalid_teaching_assignments", "Choose End or Continue once for each active teaching assignment.", "teachingAssignments");

  for (const [id, action] of choices) {
    if (action === "end" && conflicts.assignments.has(`continue:${id}`))
      return fail("operation_conflict", "Choose one outcome for each active teaching assignment.", "teachingAssignments");
    if (action === "continue") conflicts.assignments.add(`continue:${id}`);
  }
  const replacement = { ...source, role: replacementRole, beginDate: date };
  if (!endAssignment(context, source)) return;
  addRole(context, replacement);
  for (const row of active) {
    if (choices.get(row.sourcedId) === "end" && !endAssignment(context, row)) return;
  }
}
