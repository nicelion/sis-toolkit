import { enrollmentRoles } from "./creation.js";
import { gradeKey } from "./course-grades.js";
import { gap } from "./grouping.js";
import { familyDefaults, defaultCompositionWeights, type FamilySettings } from "./families.js";
import { activeOn } from "./assignments.js";
import type { Snapshot } from "./snapshot.js";

/** Population observed at a revision compared with its generation preferences. */
export interface FamilyReport {
  /** Effective family settings, if available. */
  settings: FamilySettings | undefined;
  /** Distinct people, memberships and student–adult links. */
  counts: {
    /** Students with a current student role. */
    students: number;
    /** Families with at least one current student. */
    families: number;
    /** Distinct linked adults. */
    adults: number;
    /** Distinct student–adult links. */
    pairs: number;
    /** Linked adults who also hold staff roles. */
    staffParents: number;
    /** Families whose students attend different schools. */
    crossSchoolFamilies: number;
    /** Families assigned the blended composition. */
    blendedFamilies: number;
    /** Students whose sibling group includes multiple surnames. */
    studentsWithDifferingSiblingSurnames: number;
    /** Students without any linked adult. */
    studentsWithoutContacts: number;
  };
  /** Requested proportions and observed frequencies. */
  comparisons: Array<{
    /** Population or distribution being measured. */
    group: string;
    /** Outcome within the group. */
    category: string;
    /** Target proportion after normalizing weights. */
    requested: number;
    /** Fraction measured, or null for an empty population. */
    observed: number | null;
    /** Observations matching the category. */
    count: number;
    /** Observations in the group. */
    total: number;
  }>;
  /** Limitations and reasons for departures from preferences. */
  notes: string[];
}

/** Current students and their distinct contacts, grouped only by known primary membership. */
export function familyReport({ roster, families = [], settings, effectiveDate }: Pick<Snapshot,
  "roster" | "families" | "settings" | "effectiveDate">): FamilyReport {
  const users = new Map(roster.files["users.csv"]?.rows.map(user => [user.sourcedId, user]));
  const students = new Map<string, string>();
  const staff = new Set<string>();
  for (const row of roster.files["roles.csv"]?.rows ?? []) {
    if (effectiveDate && !activeOn(row, effectiveDate)) continue;
    if (row.role === "student") students.set(row.userSourcedId, row.orgSourcedId);
    if (Object.hasOwn(enrollmentRoles, row.role)) staff.add(row.userSourcedId);
  }

  const adults = new Set<string>();
  const pairs = new Set<string>();
  const linked = new Set<string>();
  function link(student: string, adult: string) {
    if (!students.has(student) || students.has(adult)) return;
    adults.add(adult);
    linked.add(student);
    pairs.add(JSON.stringify([student, adult]));
  }
  for (const user of users.values()) {
    for (const id of user.agentSourcedIds ?? []) {
      if (students.has(user.sourcedId)) link(user.sourcedId, id);
      else link(id, user.sourcedId);
    }
  }
  const counts = {
    students: students.size, families: 0, adults: adults.size, pairs: pairs.size,
    staffParents: [...adults].filter(id => staff.has(id)).length,
    crossSchoolFamilies: 0, blendedFamilies: 0, studentsWithDifferingSiblingSurnames: 0,
    studentsWithoutContacts: students.size - linked.size
  };
  const sizes: string[] = [];
  const compositions: string[] = [];
  const gaps: string[] = [];
  const deviations = { familySize: 0, gradeGap: 0, school: 0, composition: 0 };
  const memberships = new Map<string, number>();
  const grade = (id: string) => users.get(id)?.grades?.[0];
  let siblings = 0, sameSchool = 0, sameSurname = 0;
  for (const family of families) {
    const children = family.studentIds.filter(id => students.has(id));
    if (!children.length) continue;
    counts.families++;
    sizes.push(children.length >= 5 ? "5+" : String(children.length));
    if (family.composition) compositions.push(family.composition);
    for (const key of family.deviations ?? []) deviations[key]++;
    for (const id of family.adultIds) memberships.set(id, (memberships.get(id) ?? 0) + 1);
    const first = children[0]!;
    for (const other of children.slice(1)) {
      siblings++;
      if (students.get(first) === students.get(other)) sameSchool++;
      if (users.get(first)?.familyName === users.get(other)?.familyName) sameSurname++;
      const a = grade(first), b = grade(other);
      if (a && b) gaps.push(gap(gradeKey(a), gradeKey(b)));
    }
    if (family.composition === "blended") counts.blendedFamilies++;
    if (new Set(children.map(id => students.get(id))).size > 1) counts.crossSchoolFamilies++;
    if (new Set(children.map(id => users.get(id)?.familyName)).size > 1)
      counts.studentsWithDifferingSiblingSurnames += children.length;
  }
  const notes: string[] = [];
  const comparisons: FamilyReport["comparisons"] = [];
  function compare(group: string, category: string, requested: number, count: number, total: number) {
    comparisons.push({ group, category, requested, count, total, observed: total ? count / total : null });
  }
  function distribution(group: string, weights: Record<string, number | undefined>, values: string[]) {
    const sum = Object.values(weights).reduce<number>((n, weight) => n + (weight ?? 0), 0);
    for (const category of [...new Set([...Object.keys(weights), ...values])].sort()) {
      compare(group, category, (weights[category] ?? 0) / sum,
        values.filter(value => value === category).length, values.length);
    }
  }
  const preferences = settings.families;
  if (counts.students && !counts.families)
    notes.push("No primary families recorded. Links alone cannot establish sibling groups.");
  if (preferences?.mode === "realistic") {
    distribution("Family size", preferences.familySizeWeights!, sizes);
    distribution("Grade gap", preferences.gradeGapWeights!, gaps);
    distribution("Composition", preferences.compositionWeights ?? defaultCompositionWeights, compositions);
    compare("Siblings", "Same school", preferences.sameSchoolProbability!, sameSchool, siblings);
    compare("Siblings", "Shared surname", preferences.sharedSurnameProbability!, sameSurname, siblings);
    compare("Students", "Hyphenated surname", preferences.hyphenatedSurnameProbability!,
      [...students.keys()].filter(id => users.get(id)?.familyName?.includes("-")).length, students.size);
    compare("Students", "No contacts", preferences.studentsWithoutContacts ?? familyDefaults.studentsWithoutContacts, counts.studentsWithoutContacts, students.size);
    compare("Staff", "Parents", preferences.staffParents ?? familyDefaults.staffParents, counts.staffParents, staff.size);
    compare("Contacts", "Multiple families", preferences.overlappingAdults ?? familyDefaults.overlappingAdults,
      [...adults].filter(id => (memberships.get(id) ?? 0) > 1).length, counts.adults);
    notes.push("Weights guide sampling. Totals include explicit families and later changes. Sibling comparisons use the first enrolled child in each family.");
    const grades = new Set([...students.keys()].flatMap(id => (users.get(id)?.grades ?? []).map(gradeKey)));
    if (grades.size === 1 && comparisons.some(row => row.group === "Grade gap" && row.category !== "0" && row.requested))
      notes.push("Students occupy one grade, so only a zero grade gap is possible.");
    if (new Set(students.values()).size === 1 && preferences.sameSchoolProbability! < 1)
      notes.push("Only one school has students, so siblings cannot attend different schools.");
    if (deviations.familySize) notes.push(`Too few students remained for a requested family size. Families affected · ${deviations.familySize}`);
    if (deviations.gradeGap) notes.push(`No sibling was available at a requested grade gap. Families affected · ${deviations.gradeGap}`);
    if (deviations.composition) notes.push(`No requested composition fit the adult limit. Used a single parent · ${deviations.composition}`);
    if (deviations.school) notes.push(`No sibling matched the preferred school placement. Families affected · ${deviations.school}`);
  }
  return { settings: structuredClone(preferences), counts, comparisons, notes };
}
