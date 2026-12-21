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
const member = z.strictObject({
  /** Reserved user sourcedId. */
  sourcedId: text,
  /** Explicit given name. */
  givenName: text.optional(),
  /** Explicit surname. */
  familyName: text.optional()
});
const explicitFamily = z.strictObject({
  /** Stable family identifier. */
  id: text,
  /** Household pattern. */
  composition: composition,
  /** Reserved student positions. */
  students: z.array(member.extend({
    /** Zero-based index of the school. */
    schoolIndex: z.number().int().nonnegative(),
    /** Persistent school reference, taking precedence over the display index. */
    schoolSettingsId: z.int().nonnegative().optional(),
    /** Grade at the school. */
    grade: text
  })).min(1),
  /** New adults or references to existing users. */
  adults: z.array(z.union([member, z.strictObject({
    /** Existing adult sourcedId. */
    ref: text
  })])),
  /** Student–adult relationships. */
  relationships: z.array(z.strictObject({
    /** Student sourcedId. */
    studentId: text,
    /** Adult sourcedId. */
    adultId: text,
    /** Precise family relationship. */
    relationship: text,
    /** Whether the adult is a guardian of this student. */
    guardian: z.boolean(),
    /** Explicit OneRoster role for this link. */
    role: role.optional()
  }))
});
/** Reserved family members and links. School positions use zero-based indexes. */
export type ExplicitFamily = z.infer<typeof explicitFamily>;
export const familySettings = z.strictObject({
  /** Optional users.csv extensions for precise labels and family memberships. */
  metadata: z.strictObject({
    /** Include relationship labels in user metadata. */
    relationships: z.boolean().optional(),
    /** Include family IDs in user metadata. */
    ids: z.boolean().optional()
  }).optional(),
  /** Base preferences before district overrides. */
  preset: z.enum(["realistic", "complex", "minimal"]).optional(),
  /** Maximum adult count per generated family. */
  maxAdults: z.number().int().positive().optional(),
  /** Families reserved before sampling. */
  explicit: z.array(explicitFamily).optional(),
  ...groupingSettings.shape,
  /** Choose weighted families, fixed contacts or no contacts. */
  mode: z.enum(["realistic", "fixed", "none"]),
  /** Relative frequencies of household patterns. */
  compositionWeights: z.partialRecord(composition, z.number().nonnegative())
    .refine(weights => Object.values(weights).some(weight => weight > 0), "Expected a positive composition weight").optional(),
  /** Probability of a student having no contacts. */
  studentsWithoutContacts: probability.optional(),
  /** Target proportion of staff who are parents. */
  staffParents: probability.optional(),
  /** Target proportion of adults shared by families. */
  overlappingAdults: probability.optional(),
  /** OneRoster roles keyed by relationship label. */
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

export const familyDefaults = {
  ...groupingDefaults, compositionWeights: defaultCompositionWeights,
  maxAdults: 6, studentsWithoutContacts: 0.01, overlappingAdults: 0.03, staffParents: 0.15
};

export function resolveFamilies(settings: FamilySettings): FamilySettings {
  if (settings.mode !== "realistic") return settings;
  const preset = settings.preset ?? "realistic";
  return structuredClone({ preset, ...familyDefaults, ...presets[preset], ...settings });
}

const id = z.string().min(1);
const relationship = z.strictObject({
  /** Student sourcedId. */
  studentId: id,
  /** Linked adult sourcedId. */
  adultId: id,
  /** Precise relationship, when known. */
  relationship: id.optional(),
  /** Whether this adult is a guardian of this student. */
  guardian: z.boolean().optional(),
  /** OneRoster role for this link. */
  role: role.optional()
});
export const family = z.strictObject({
  /** Stable district family ID. */
  id: id,
  /** Selected household pattern. */
  composition: composition.optional(),
  /** Preferences that could not be satisfied during grouping. */
  deviations: z.array(z.enum(["familySize", "gradeGap", "school", "composition"])).optional(),
  /** Students whose primary family is this one. */
  studentIds: z.array(id),
  /** Adult members, including those shared with other families. */
  adultIds: z.array(id),
  /** Explicit links between individual members. */
  relationships: z.array(relationship)
});
/** A district family. Student membership identifies the primary family. */
export type Family = z.infer<typeof family>;
/** One explicit student–adult link, independent of family membership. */
export type FamilyRelationship = z.infer<typeof relationship>;

export interface FamilyAssignment {
  adultId: string;
  school: string;
  role: NonNullable<FamilyRelationship["role"]>;
}

export function assignmentKey({ adultId, school, role }: FamilyAssignment) {
  return JSON.stringify([adultId, school, role]);
}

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
