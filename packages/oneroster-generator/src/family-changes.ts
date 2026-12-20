import { z } from "zod";
import { activeOn } from "./assignments.js";
import { resolveFamilyRole } from "./families.js";
import type { OperationContext } from "./scenario.js";

const text = z.string().refine(value => value.trim().length > 0);
const pair = z.strictObject({ studentId: text, adultId: text });
const familyChange = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("change-surname"), userId: text, familyName: text }),
  z.strictObject({ kind: z.literal("link-sibling"), studentId: text, siblingId: text }),
  pair.extend({ kind: z.literal("remove-family-link") }),
  pair.extend({
    kind: z.literal("set-family-link"), familyId: text.optional(), relationship: text, guardian: z.boolean(),
    role: z.enum(["parent", "guardian", "relative"]).optional()
  })
]);

/**
 * Edit a family using existing user IDs. Use `set-family-link` to add or update
 * one adult's relationship to one active student. Supply relationship and
 * guardian and, for an unassigned student, a new or existing familyId.
 * Supply a role override for an unmapped custom label.
 * To replace a guardian, combine `remove-family-link` and `set-family-link`
 * in one scenario. Removing a link leaves adult membership intact.
 * `link-sibling` moves studentId to siblingId's primary family with their own
 * contacts. `change-surname` sets familyName without regenerating credentials.
 */
export type FamilyChange = z.infer<typeof familyChange>;

export function changeFamily({ draft, effectiveDate, fail, roleResolutions }: OperationContext, operation: FamilyChange) {
  const parsed = familyChange.safeParse(operation);
  if (!parsed.success) return fail("invalid_operation", "Supply a valid family change.", parsed.error.issues[0]?.path.join("."));
  const users = draft.roster.files["users.csv"]?.rows ?? [];
  if (parsed.data.kind === "change-surname") {
    const { userId, familyName } = parsed.data;
    const user = users.find(row => row.sourcedId === userId);
    if (!user) return fail("unknown_user", "Choose a user from this roster.", "userId");
    user.familyName = familyName;
    return;
  }
  const roles = draft.roster.files["roles.csv"]?.rows ?? [];
  const { studentId } = parsed.data;
  let family = draft.families?.find(row => row.studentIds.includes(studentId));
  const student = users.find(row => row.sourcedId === studentId);
  if (!student || !roles.some(row => row.userSourcedId === studentId && row.role === "student" && activeOn(row, effectiveDate)))
    return fail("invalid_student", "Choose an active student.", "studentId");
  if (parsed.data.kind === "link-sibling") {
    const { siblingId } = parsed.data;
    const target = draft.families?.find(row => row.studentIds.includes(siblingId));
    if (!target || target === family || siblingId === studentId)
      return fail("invalid_sibling", "Choose a sibling from another family.", "siblingId");
    target.studentIds.push(studentId);
    if (!family) return;
    family.studentIds = family.studentIds.filter(id => id !== studentId);
    for (const pair of family.relationships) {
      if (pair.studentId !== studentId) continue;
      if (!target.adultIds.includes(pair.adultId)) target.adultIds.push(pair.adultId);
      target.relationships.push(pair);
    }
    family.relationships = family.relationships.filter(row => row.studentId !== studentId);
    return;
  }
  const { adultId } = parsed.data;
  const adult = users.find(row => row.sourcedId === adultId);
  if (!adult || roles.some(row => row.userSourcedId === adultId && row.role === "student"))
    return fail("invalid_adult", "Choose an existing adult.", "adultId");
  if (parsed.data.kind === "set-family-link" && parsed.data.familyId) {
    const id = parsed.data.familyId;
    if (family && family.id !== id) return fail("invalid_family", "Student already has another primary family.", "familyId");
    if (!family) {
      const families = draft.families ??= [];
      family = families.find(row => row.id === id);
      if (!family) {
        family = { id, studentIds: [], adultIds: [], relationships: [] };
        families.push(family);
      }
      family.studentIds.push(studentId);
    }
  }
  if (!family) return fail("invalid_family", "Specify the student's primary family.", "familyId");
  const current = family.relationships.find(row => row.studentId === studentId && row.adultId === adultId);
  if (parsed.data.kind === "remove-family-link") {
    if (!current) return fail("unknown_link", "Choose an existing family relationship.", "adultId");
    if (!current.role) return fail("ambiguous_family_role", "Set the adult’s role for this student before removing the link.", "adultId");
    family.relationships = family.relationships.filter(row => row !== current);
    student.agentSourcedIds = student.agentSourcedIds?.filter(id => id !== adultId);
    adult.agentSourcedIds = adult.agentSourcedIds?.filter(id => id !== studentId);
    return;
  }
  const { kind, familyId, ...link } = parsed.data;
  const role = resolveFamilyRole(link, draft.settings.families?.relationshipRoles);
  if (!role) return fail("invalid_relationship", "Specify a role for this relationship.", "relationship");
  if (!family.adultIds.includes(adultId)) family.adultIds.push(adultId);
  if (current && !current.role) roleResolutions.push({ studentId, adultId, role });
  if (current) Object.assign(current, link, { role });
  else family.relationships.push({ ...link, role });
  student.agentSourcedIds = [...new Set([...student.agentSourcedIds ?? [], adultId])];
  adult.agentSourcedIds = [...new Set([...adult.agentSourcedIds ?? [], studentId])];
  if (!roles.some(row => row.userSourcedId === adultId && activeOn(row, effectiveDate))) adult.enabledUser = true;
}
