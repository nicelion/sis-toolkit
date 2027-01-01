import type { TemporaryReference } from "./references.js";
import type { EntityFields } from "./entities.js";
import { enrollmentRoles } from "./creation.js";
import { z } from "zod";
import { activeOn, activeEnrollment, classTermEndOn, classTerms, endAssignment, addRole, assignmentId } from "./assignments.js";
import { createEnrollment } from "./engine.js";
import type { OperationContext } from "./scenario.js";

/** Move a student between schools without replacing the user. */
export interface SchoolTransfer {
  /** Transfer operation. */
  kind: "school-transfer";
  /** Student sourced ID. */
  userId: string;
  /** School with an active student role. */
  sourceSchoolId: string;
  /** Different school in the same district. */
  destinationSchoolId: string | TemporaryReference;
  /** Classes at the new school. Omit for membership only. */
  destinationClassIds?: readonly string[];
}

const id = z.string().min(1);
const transfer = z.strictObject({
  kind: z.literal("school-transfer"), userId: id, sourceSchoolId: id,
  destinationSchoolId: id, destinationClassIds: z.array(id).optional()
});

function place(context: OperationContext, schoolId: string, userId: string, classIds: readonly string[],
  terms: ReturnType<typeof classTerms>, field: string, role: EntityFields<"enrollment">["role"] = "student") {
  const { draft: { roster: { files } }, effectiveDate: date, fail } = context;
  const rows = [...files["enrollments.csv"]?.rows ?? []];
  for (const [index, classId] of classIds.entries()) {
    const path = field === "destinationClassId" ? field : field + "[" + index + "]";
    if (classIds.indexOf(classId) !== index) return fail("duplicate_class", "Choose each destination class only once.", path);
    const section = files["classes.csv"]?.rows.find(row => row.sourcedId === classId && row.schoolSourcedId === schoolId);
    if (!section) return fail("invalid_class", "Choose a destination class at the selected school.", path);
    const endDate = classTermEndOn(classId, date, terms);
    if (!endDate) return fail("outside_term", "The destination class has no term on the Effective date.", path);

    if (rows.some(row => row.userSourcedId === userId && row.classSourcedId === classId && row.role === role &&
      (!row.beginDate || row.beginDate < endDate) && (!row.endDate || row.endDate > date)))
      return fail("duplicate_enrollment", "This person already has an overlapping enrollment in the class for this role.", path);
    const sourcedId = assignmentId(context, "enrollment", schoolId, classId + "-" + userId);
    rows.push({ ...createEnrollment(sourcedId, classId, schoolId, userId, role, role === "teacher" ? false : undefined, undefined, undefined),
      beginDate: date, endDate });
  }
  if (classIds.length) files["enrollments.csv"] = { mode: "bulk", rows };
}

export function transferStudent(context: OperationContext, operation: SchoolTransfer) {
  const { draft: { roster }, effectiveDate: date, fail } = context;
  const destination = context.references.resolve(context, operation.destinationSchoolId, "school", "destinationSchoolId");
  if (destination === undefined) return;
  operation.destinationSchoolId = destination;
  if (!transfer.safeParse(operation).success) return fail("invalid_operation", "Invalid school transfer.");
  const { userId, sourceSchoolId, destinationSchoolId, destinationClassIds = [] } = operation;
  if (context.conflicts.user(userId).has("transfer") || context.conflicts.user(userId).has("departure"))
    return fail("operation_conflict", "Choose only one School transfer per student and no departure.", "userId");
  if (context.conflicts.user(userId).has(`changed-school:${sourceSchoolId}`))
    return fail("operation_conflict", "Choose either Class enrollment change or School transfer from that school.", "sourceSchoolId");
  context.conflicts.user(userId).add(`left-school:${sourceSchoolId}`);
  context.conflicts.user(userId).add("transfer");
  const { files } = roster;
  const user = files["users.csv"]?.rows.find(row => row.sourcedId === userId);
  if (!user) return fail("unknown_user", "Choose a student from this roster.", "userId");
  const schools = files["orgs.csv"]?.rows.filter(row => row.type === "school");
  if (sourceSchoolId === destinationSchoolId || ![sourceSchoolId, destinationSchoolId].every(id => schools?.some(row => row.sourcedId === id)))
    return fail("invalid_school", "Choose two different schools for the transfer.", "destinationSchoolId");
  const roles = files["roles.csv"]?.rows.filter(row => row.userSourcedId === userId && row.role === "student") ?? [];
  const source = roles.filter(row => row.orgSourcedId === sourceSchoolId && activeOn(row, date));
  if (!source.length) return fail("inactive_membership", "This student has no active membership at the source school on the Effective date.", "sourceSchoolId");
  if (roles.some(row => row.orgSourcedId === destinationSchoolId && (!row.endDate || row.endDate > date)))
    return fail("duplicate_membership", "This student already has an active or scheduled membership at the destination school.", "destinationSchoolId");
  const terms = classTerms(roster);
  for (const row of files["enrollments.csv"]?.rows ?? []) {
    if (row.userSourcedId === userId && row.schoolSourcedId === sourceSchoolId && activeEnrollment(row, date, terms))
      if (!endAssignment(context, row)) return;
  }
  for (const role of source) if (!endAssignment(context, role)) return;
  addRole(context, { userSourcedId: userId, orgSourcedId: destinationSchoolId, beginDate: date, role: "student", roleType: "primary", endDate: undefined });
  user.primaryOrgSourcedId = destinationSchoolId;
  place(context, destinationSchoolId, userId, destinationClassIds, terms, "destinationClassIds");
}

/** Add dated class assignments for an existing school membership. */
export interface ClassPlacement {
  /** Placement operation. */
  kind: "class-placement";
  /** Person with an active school role. */
  userId: string;
  /** School offering every requested class. */
  schoolId: string;
  /** Existing role at the school. */
  role: EntityFields<"role">["role"];
  /** At least one distinct class. */
  classIds: readonly string[];
}

/** End one student enrollment and start another at the same school. */
export interface ClassEnrollmentChange {
  /** Section change operation. */
  kind: "class-enrollment-change";
  /** Student sourced ID. */
  userId: string;
  /** Active assignment to end. */
  sourceEnrollmentId: string;
  /** Different class at the same school. */
  destinationClassId: string;
}

const placement = z.strictObject({
  kind: z.literal("class-placement"), userId: id, schoolId: id, role: id, classIds: z.array(id).min(1)
});
const change = z.strictObject({
  kind: z.literal("class-enrollment-change"), userId: id, sourceEnrollmentId: id, destinationClassId: id
});

export function placeInClasses(context: OperationContext, operation: ClassPlacement) {
  const { draft: { roster }, effectiveDate: date, fail } = context;
  if (!placement.safeParse(operation).success) return fail("invalid_operation", "Select a school, person, role and at least one destination class.");
  const { userId, schoolId, role, classIds } = operation;
  const membership = roster.files["roles.csv"]?.rows.find(row => row.userSourcedId === userId &&
    row.orgSourcedId === schoolId && row.role === role && activeOn(row, date));
  const enrollmentRole = role === "student" ? role : Object.hasOwn(enrollmentRoles, role)
    ? enrollmentRoles[role as keyof typeof enrollmentRoles] : undefined;
  if (!membership || !enrollmentRole || !roster.files["orgs.csv"]?.rows.some(row => row.type === "school" && row.sourcedId === schoolId))
    return fail("inactive_membership", "Choose an existing person with a matching active role at the selected school on the Effective date.", "role");
  if (context.conflicts.user(userId).has("departure") || context.conflicts.assignments.has(`staff-role-change:${membership.sourcedId}`))
    return fail("operation_conflict", "Cannot place a departing user or use a role chosen to end.", "userId");
  context.conflicts.user(userId).add("placement");
  context.conflicts.assignments.add(`placement-role:${membership.sourcedId}`);
  place(context, schoolId, userId, classIds, classTerms(roster), "classIds", enrollmentRole);
}

export function changeEnrollment(context: OperationContext, operation: ClassEnrollmentChange) {
  const { draft: { roster }, effectiveDate: date, fail } = context;
  if (!change.safeParse(operation).success) return fail("invalid_operation", "Invalid enrollment change.");
  const { userId, sourceEnrollmentId, destinationClassId } = operation;
  const terms = classTerms(roster);
  if (context.conflicts.user(userId).has("departure") || context.conflicts.assignments.has(`change-source:${sourceEnrollmentId}`))
    return fail("operation_conflict", "Choose one change per enrollment and no departure.", "sourceEnrollmentId");
  context.conflicts.user(userId).add("enrollment-change");
  context.conflicts.assignments.add(`change-source:${sourceEnrollmentId}`);
  const source = roster.files["enrollments.csv"]?.rows.find(row => row.sourcedId === sourceEnrollmentId &&
    row.userSourcedId === userId && row.role === "student");
  if (source) {
    if (context.conflicts.user(userId).has(`left-school:${source.schoolSourcedId}`))
      return fail("operation_conflict", "Choose either Class enrollment change or School transfer from that school.", "sourceEnrollmentId");
    context.conflicts.user(userId).add(`changed-school:${source.schoolSourcedId}`);
  }
  if (!source || !activeEnrollment(source, date, terms))
    return fail("inactive_enrollment", "Choose an active Class enrollment for this student on the Effective date.", "sourceEnrollmentId");
  if (!roster.files["roles.csv"]?.rows.some(row => row.userSourcedId === userId && row.role === "student" &&
      row.orgSourcedId === source.schoolSourcedId && activeOn(row, date)))
    return fail("inactive_membership", "This student has no active membership at the school on the Effective date.", "userId");
  if (source.classSourcedId === destinationClassId)
    return fail("invalid_class", "Choose a different class for the section change.", "destinationClassId");
  if (!endAssignment(context, source)) return;
  place(context, source.schoolSourcedId, userId, [destinationClassId], terms, "destinationClassId");
}
