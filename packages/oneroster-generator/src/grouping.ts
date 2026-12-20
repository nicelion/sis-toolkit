import type { Family } from "./families.js";
import { z } from "zod";
import type { Faker } from "@faker-js/faker";
import { gradeKey } from "./course-grades.js";

const weight = z.number().nonnegative();
const positive = (values: Record<string, number | undefined>) => Object.values(values).some(value => value);
export const groupingSettings = z.strictObject({
  /** Maximum number of students per generated family. */
  maxChildren: z.number().int().positive().optional(),
  /** Relative frequencies by student count. */
  familySizeWeights: z.partialRecord(z.enum(["1", "2", "3", "4", "5+"]), weight).refine(positive, "Include a positive weight").optional(),
  /** Relative frequencies by difference in grade. */
  gradeGapWeights: z.partialRecord(z.enum(["0", "1", "2", "3", "4", "5-6", "7+"]), weight).refine(positive, "Include a positive weight").optional(),
  /** Probability of joining an existing family on arrival. */
  existingFamilyProbability: z.number().min(0).max(1).optional(),
  /** Probability of preferring siblings at the same school. */
  sameSchoolProbability: z.number().min(0).max(1).optional(),
  /** Probability of sharing the family surname. */
  sharedSurnameProbability: z.number().min(0).max(1).optional(),
  /** Probability of assigning a hyphenated surname. */
  hyphenatedSurnameProbability: z.number().min(0).max(1).optional(),
});
export const groupingDefaults = {
  maxChildren: 8,
  familySizeWeights: { 1: 50, 2: 32, 3: 13, 4: 4, "5+": 1 },
  gradeGapWeights: { 0: 3, 1: 15, 2: 30, 3: 25, 4: 15, "5-6": 8, "7+": 4 },
  existingFamilyProbability: 0.2,
  sameSchoolProbability: 0.95,
  sharedSurnameProbability: 0.95,
  hyphenatedSurnameProbability: 0.03,
};
type Preferences = z.infer<typeof groupingSettings>;

export function gap(a: string, b: string) {
  if (a === b) return "0";
  const rank = (key: string) => key === "EC" ? -2 : key === "PK" ? -1 : key === "KG" ? 0 : Number(key);
  const distance = Math.abs(rank(a) - rank(b));
  return distance >= 7 ? "7+" : distance >= 5 ? "5-6" : String(distance);
}

function choose(random: Faker, weights: Record<string, number | undefined>, eligible: (key: string) => boolean) {
  const choices = Object.entries(weights).flatMap(([value, weight]) => weight && eligible(value) ? [{ value, weight }] : []);
  return choices.length ? random.helpers.weightedArrayElement(choices) : undefined;
}

/** A generated student's position in the district, before assigning contacts. */
export interface StudentPosition {
  studentId: string;
  schoolIndex: number;
  grade: string;
}

export function groupStudents(students: StudentPosition[], preferences: Preferences, random: Faker) {
  const { maxChildren, familySizeWeights, gradeGapWeights, sameSchoolProbability } = { ...groupingDefaults, ...preferences };
  const pools = new Map<string, Map<number, StudentPosition[]>>();
  const order = new Map(students.map((student, index) => [student, index]));
  const shuffled = random.helpers.shuffle(students);
  for (const student of shuffled) {
    const grade = gradeKey(student.grade);
    const schools = pools.get(grade) ?? new Map<number, StudentPosition[]>();
    const pool = schools.get(student.schoolIndex) ?? [];
    pool.push(student);
    schools.set(student.schoolIndex, pool);
    pools.set(grade, schools);
  }

  const groups = [];
  const used = new Set<string>();
  // Traverse in reverse insertion order so an unused anchor is always last in its pool.
  for (const anchor of shuffled.reverse()) {
    if (used.has(anchor.studentId)) continue;
    const grade = gradeKey(anchor.grade);
    pools.get(grade)!.get(anchor.schoolIndex)!.pop();
    const group = [anchor];
    const deviations = new Set<NonNullable<Family["deviations"]>[number]>();
    const remaining = Math.min(maxChildren, students.length - used.size);
    used.add(anchor.studentId);
    const bucket = choose(random, familySizeWeights, key => parseInt(key) <= remaining);
    if (!bucket) deviations.add("familySize");
    const size = bucket === "5+" ? random.number.int({ min: 5, max: remaining }) : Number(bucket ?? remaining);
    while (group.length < size) {
      const candidates = [...pools].flatMap(([other, schools]) => [...schools].flatMap(([school, pool]) =>
        pool.length ? [{ gap: gap(grade, other), same: school === anchor.schoolIndex, pool }] : []));
      const target = choose(random, gradeGapWeights, key => candidates.some(c => c.gap === key));
      if (!target) deviations.add("gradeGap");
      const eligible = candidates.filter(c => !target || c.gap === target);
      const same = random.number.float() < sameSchoolProbability;
      const preferred = eligible.filter(c => c.same === same);
      if (!preferred.length) deviations.add("school");
      const pool = random.helpers.arrayElement(preferred.length ? preferred : eligible).pool;
      const sibling = pool.pop()!;
      used.add(sibling.studentId);
      group.push(sibling);
    }
    group.sort((a, b) => order.get(a)! - order.get(b)!);
    groups.push({ group, deviations: [...deviations] });
  }
  return groups;
}

interface Name {
  familyName: string;
}

/** Staff and previously named adults retain their identities across families. */
export function assignSurnames(family: Family, people: Map<string, Name>, reserved: Set<string>,
  preferences: Preferences, random: Faker) {
  const { sharedSurnameProbability, hyphenatedSurnameProbability } = { ...groupingDefaults, ...preferences };
  const fixed = [...family.studentIds, ...family.adultIds].find(id => reserved.has(id));
  const first = family.studentIds[0]!;
  const shared = fixed ? people.get(fixed)!.familyName : people.get(first)!.familyName.split("-")[0]!;
  const [adult] = family.adultIds;
  if (adult && !reserved.has(adult)) people.get(adult)!.familyName = shared;
  for (const id of family.adultIds) reserved.add(id);
  const taken = new Set([shared]);
  function different() {
    let name;
    do name = random.person.lastName().split("-")[0]!;
    while (taken.has(name));
    taken.add(name);
    return name;
  }
  const second = family.adultIds.map(id => people.get(id)!.familyName).find(name => name !== shared) ?? different();
  taken.add(second);
  const style = (name: string) => random.number.float() < hyphenatedSurnameProbability ? name + "-" + second : name;
  const common = style(shared);
  for (const id of family.studentIds) {
    if (reserved.has(id)) continue;
    const match = (!fixed && id === first) || random.number.float() < sharedSurnameProbability;
    people.get(id)!.familyName = match ? common : style(different());
  }
}
