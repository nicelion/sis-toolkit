import { groupingDefaults, groupingSettings } from "./grouping.js";
import { z } from "zod";

export const defaultCompositionWeights = {
  twoSharedParents: 45, singleParent: 20, separatedParents: 12, blended: 12,
  parentsAndExtendedFamily: 6, grandparentLed: 3, otherGuardians: 2
};
const composition = z.enum(Object.keys(defaultCompositionWeights) as (keyof typeof defaultCompositionWeights)[]);
const role = z.enum(["parent", "guardian", "relative"]);
const probability = z.number().min(0).max(1);
const text = z.string().refine(value => value.trim().length > 0);
const member = z.strictObject({ sourcedId: text, givenName: text.optional(), familyName: text.optional() });
const explicitFamily = z.strictObject({
  id: text, composition,
  students: z.array(member.extend({ schoolIndex: z.number().int().nonnegative(), grade: text })).min(1),
  adults: z.array(z.union([member, z.strictObject({ ref: text })])),
  relationships: z.array(z.strictObject({
    studentId: text, adultId: text, relationship: text, guardian: z.boolean(), role: role.optional()
  }))
});
/** Reserved family members and links. School positions use zero-based indexes. */
export type ExplicitFamily = z.infer<typeof explicitFamily>;
export const familySettings = z.strictObject({
  /** Optional users.csv extensions for precise labels and family memberships. */
  metadata: z.strictObject({ relationships: z.boolean().optional(), ids: z.boolean().optional() }).optional(),
  preset: z.enum(["realistic", "complex", "minimal"]).optional(),
  maxAdults: z.number().int().positive().optional(),
  explicit: z.array(explicitFamily).optional(),
  ...groupingSettings.shape,
  mode: z.enum(["realistic", "fixed", "none"]),
  compositionWeights: z.partialRecord(composition, z.number().nonnegative())
    .refine(weights => Object.values(weights).some(weight => weight > 0), "Expected a positive composition weight").optional(),
  studentsWithoutContacts: probability.optional(),
  staffParents: probability.optional(),
  overlappingAdults: probability.optional(),
  relationshipRoles: z.record(z.string().trim().min(1), role).optional()
});
/** How a district generates family contacts. */
export type FamilySettings = z.infer<typeof familySettings>;

const presets = {
  realistic: {},
  complex: {
    compositionWeights: { ...defaultCompositionWeights, twoSharedParents: 20, blended: 37 },
    sameSchoolProbability: 0.5, overlappingAdults: 0.2, staffParents: 0.4
  },
  minimal: {
    familySizeWeights: { 1: 1 }, compositionWeights: { singleParent: 1 },
    overlappingAdults: 0, staffParents: 0, studentsWithoutContacts: 0, existingFamilyProbability: 0
  }
};

export function resolveFamilies(settings: FamilySettings): FamilySettings {
  if (settings.mode !== "realistic") return settings;
  const preset = settings.preset ?? "realistic";
  return {
    preset, ...groupingDefaults, compositionWeights: defaultCompositionWeights,
    maxAdults: 6, studentsWithoutContacts: 0.01, overlappingAdults: 0.03, staffParents: 0.15,
    ...presets[preset], ...settings
  };
}

const id = z.string().min(1);
const relationship = z.strictObject({
  studentId: id, adultId: id, relationship: id.optional(),
  guardian: z.boolean().optional(), role: role.optional()
});
export const family = z.strictObject({
  id, composition: composition.optional(),
  deviations: z.array(z.enum(["familySize", "gradeGap", "school"])).optional(),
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

/** Resolve a link before projection. Unmapped custom labels need an explicit role. */
export function resolveFamilyRole(
  pair: Pick<FamilyRelationship, "relationship" | "guardian"> & Partial<Pick<FamilyRelationship, "role">>,
  mappings: FamilySettings["relationshipRoles"] = {}
): FamilyRelationship["role"] | undefined {
  if (pair.role) return pair.role;
  const label = pair.relationship;
  if (!label) return undefined;
  if (Object.hasOwn(mappings, label)) return mappings[label];
  switch (label) {
    case "mother": case "father": case "parent": case "adoptiveParent":
    case "stepmother": case "stepfather": case "stepparent":
      return "parent";
    case "legalGuardian": case "fosterParent":
      return "guardian";
    case "grandmother": case "grandfather": case "grandparent": case "aunt": case "uncle":
    case "adultSibling": case "otherRelative": case "otherAdult": case "unknown":
      return pair.guardian ? "guardian" : "relative";
  }
}
