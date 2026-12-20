import { z } from "zod";
import { activeOn } from "./assignments.js";
import { resolveFamilyRole } from "./families.js";
import type { OperationContext } from "./scenario.js";

const text = z.string().refine(value => value.trim().length > 0);
const pair = z.strictObject({ studentId: text, adultId: text });
const change = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("change-surname"), userId: text, familyName: text }),
  z.strictObject({ kind: z.literal("link-sibling"), studentId: text, siblingId: text }),
  pair.extend({ kind: z.literal("remove-family-link") }),
  pair.extend({
    kind: z.literal("set-family-link"), relationship: text, guardian: z.boolean(),
    role: z.enum(["parent", "guardian", "relative"]).optional()
  })
]);

/** Edit a family's membership, relationships or names using existing user IDs. */
export type FamilyChange = z.infer<typeof change>;

export function changeFamily({ draft, effectiveDate, fail }: OperationContext, operation: FamilyChange) {
  const parsed = change.safeParse(operation);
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
  const family = draft.families?.find(row => row.studentIds.includes(studentId));
  const student = users.find(row => row.sourcedId === studentId);
  if (!family || !student || !roles.some(row => row.userSourcedId === studentId && row.role === "student" && activeOn(row, effectiveDate)))
    return fail("invalid_student", "Choose an active student with a known family.", "studentId");
  if (parsed.data.kind === "link-sibling") {
    const { siblingId } = parsed.data;
    const target = draft.families?.find(row => row.studentIds.includes(siblingId));
    if (!target || target === family)
      return fail("invalid_sibling", "Choose a sibling from another family.", "siblingId");
    family.studentIds = family.studentIds.filter(id => id !== studentId);
    target.studentIds.push(studentId);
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
  const current = family.relationships.find(row => row.studentId === studentId && row.adultId === adultId);
  if (parsed.data.kind === "remove-family-link") {
    if (!current) return fail("unknown_link", "Choose an existing family relationship.", "adultId");
    family.relationships = family.relationships.filter(row => row !== current);
    student.agentSourcedIds = student.agentSourcedIds?.filter(id => id !== adultId);
    adult.agentSourcedIds = adult.agentSourcedIds?.filter(id => id !== studentId);
    return;
  }
  const { kind, ...link } = parsed.data;
  const role = resolveFamilyRole(link, draft.settings.families?.relationshipRoles);
  if (!role) return fail("invalid_relationship", "Specify a role for this relationship.", "relationship");
  if (!family.adultIds.includes(adultId)) family.adultIds.push(adultId);
  if (current) Object.assign(current, link, { role });
  else family.relationships.push({ ...link, role });
  student.agentSourcedIds = [...new Set([...student.agentSourcedIds ?? [], adultId])];
  adult.agentSourcedIds = [...new Set([...adult.agentSourcedIds ?? [], studentId])];
  if (!roles.some(row => row.userSourcedId === adultId && activeOn(row, effectiveDate))) adult.enabledUser = true;
}
