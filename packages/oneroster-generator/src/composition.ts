import type { Faker } from "@faker-js/faker";
import { familyDefaults, resolveFamilyRole, defaultCompositionWeights, type Family, type FamilySettings } from "./families.js";
import type { StudentPosition } from "./grouping.js";

/** Reserve a fraction of new adults for a second family with the same relationship.
 * Delay availability until the family is complete so two parents cannot become one. */
export function familyComposer(allocateAdult: (schoolIndex: number) => string,
  settings: FamilySettings, random: Faker, overlap: Faker, staff: string[]) {
  const available = new Map<string, string[]>();
  return (id: string, students: StudentPosition[]) => {
    const pending: [string, string][] = [];
    const family = composeFamily(id, students, settings, random, (schoolIndex, label) => {
      const reused = available.get(label)?.pop();
      if (reused) return reused;
      const parent = resolveFamilyRole({ relationship: label, guardian: true }, settings.relationshipRoles) === "parent";
      const adult = (parent ? staff.pop() : undefined) ?? allocateAdult(schoolIndex);
      if (overlap.datatype.boolean(settings.overlappingAdults ?? familyDefaults.overlappingAdults)) pending.push([label, adult]);
      return adult;
    });
    for (const [label, adult] of pending) {
      const pool = available.get(label) ?? [];
      pool.push(adult);
      available.set(label, pool);
    }
    return family;
  };
}

function composeFamily(id: string, students: StudentPosition[], settings: FamilySettings,
  random: Faker, allocateAdult: (schoolIndex: number, relationship: string) => string): Family {
  const weights = settings.compositionWeights ?? defaultCompositionWeights;
  const choices = Object.keys(defaultCompositionWeights) as (keyof typeof defaultCompositionWeights)[];
  const minimumAdults = {
    twoSharedParents: 2, singleParent: 1, separatedParents: 2, blended: students.length > 1 ? 3 : 2,
    parentsAndExtendedFamily: 4, grandparentLed: 1, otherGuardians: 1
  };
  const feasible = choices.filter(value => minimumAdults[value] <= (settings.maxAdults ?? familyDefaults.maxAdults))
    .map(value => ({ value, weight: weights[value] ?? 0 })).filter(choice => choice.weight > 0);
  const composition = feasible.length ? random.helpers.weightedArrayElement(feasible) : "singleParent";
  const family: Family = {
    id, composition, studentIds: students.map(student => student.studentId), adultIds: [], relationships: []
  };
  if (!feasible.length) family.deviations = ["composition"];
  const children = students.filter(() => !random.datatype.boolean(settings.studentsWithoutContacts ?? familyDefaults.studentsWithoutContacts));
  if (!children.length) return family;
  function contact(group: StudentPosition[], relationship: string, guardian: (index: number) => boolean = () => true) {
    if (!group.length) return;
    const adultId = allocateAdult(group[0]!.schoolIndex, relationship);
    family.adultIds.push(adultId);
    group.forEach(({ studentId }, index) => {
      const pair = { studentId, adultId, relationship, guardian: guardian(index) };
      family.relationships.push({ ...pair, role: resolveFamilyRole(pair, settings.relationshipRoles)! });
    });
  }

  const pick = (labels: string[]) => random.helpers.arrayElement(labels);
  const grandparent = () => pick(["grandmother", "grandfather", "grandparent"]);
  switch (composition) {
    case "singleParent":
      contact(children, "parent");
      break;
    case "twoSharedParents":
    case "separatedParents":
    case "parentsAndExtendedFamily": {
      const first = pick(["mother", "father", "adoptiveParent", "parent"]);
      const second = random.datatype.boolean(0.8) && (first === "mother" || first === "father")
        ? (first === "mother" ? "father" : "mother") : first;
      contact(children, first);
      contact(children, second, i => composition !== "separatedParents" || i % 2 === 1);
      if (composition === "parentsAndExtendedFamily") {
        contact(children, grandparent(), i => i % 2 === 1);
        contact(children, pick(["aunt", "uncle", "adultSibling", "otherRelative"]), () => false);
      }
      break;
    }
    case "blended":
      contact(children, "parent");
      contact(children.filter((_, i) => i % 2 === 0), pick(["stepmother", "stepfather", "stepparent"]), () => false);
      contact(children.filter((_, i) => i % 2 === 1), "parent");
      break;
    case "grandparentLed":
      contact(children, grandparent());
      break;
    case "otherGuardians":
      contact(children, pick(["legalGuardian", "fosterParent", "otherAdult"]));
      break;
  }
  return family;
}
