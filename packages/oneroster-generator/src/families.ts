import { groupingSettings } from "./grouping.js";
import { z } from "zod";

export const familySettings = z.strictObject({ ...groupingSettings.shape, mode: z.enum(["realistic", "fixed", "none"]) });
/** How a district generates family contacts. */
export type FamilySettings = z.infer<typeof familySettings>;

const id = z.string().min(1);
const relationship = z.strictObject({
  studentId: id, adultId: id, relationship: z.literal("parent"),
  guardian: z.boolean(), role: z.enum(["parent", "guardian", "relative"])
});
export const family = z.strictObject({
  deviations: z.array(z.enum(["familySize", "gradeGap", "school"])).optional(),
  id, composition: z.literal("singleParent"),
  studentIds: z.array(id), adultIds: z.array(id), relationships: z.array(relationship)
});
/** A district family. Student membership identifies the primary family. */
export type Family = z.infer<typeof family>;
/** One explicit student–adult link, independent of family membership. */
export type FamilyRelationship = z.infer<typeof relationship>;

/** Adult membership can overlap, but a student belongs to one primary family. */
export function validMembership(families: Family[]): boolean {
  const ids = new Set<string>();
  const primary = new Set<string>();
  for (const { id, studentIds, adultIds, relationships } of families) {
    if (ids.has(id)) return false;
    ids.add(id);
    const students = new Set(studentIds);
    const adults = new Set(adultIds);
    if (adults.size !== adultIds.length) return false;
    for (const studentId of studentIds) {
      if (primary.has(studentId)) return false;
      primary.add(studentId);
    }
    for (const { studentId, adultId } of relationships) {
      if (!students.has(studentId) || !adults.has(adultId)) return false;
    }
  }
  return true;
}
