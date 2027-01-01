import { en, Faker } from "@faker-js/faker";
import { familyComposer } from "./composition.js";
import type { StudentInput } from "./creation.js";
import type { createUser } from "./engine.js";
import { familyDefaults, type Family, type FamilySettings } from "./families.js";
import { assignSurnames, groupingDefaults, type StudentPosition } from "./grouping.js";

type User = ReturnType<typeof createUser>;

/** Work only on detached records. Students in the same batch can become siblings. */
export function familyArrivals(families: Family[], preferences: FamilySettings, people: Map<string, User>,
  staff: string[], seed: number[], allocateAdult: () => string, createAdult: (id: string, random: Faker) => User) {
  const streams = { names: 14, composition: 20, overlap: 21, selection: 22, staff: 23 };
  function stream(index: number) {
    const random = new Faker({ locale: [en] });
    random.seed([...seed, index]);
    return random;
  }
  const selection = stream(streams.selection);
  const names = stream(streams.names);
  const sample = stream(streams.staff);
  const assigned = new Set(families.flatMap(family => family.adultIds));
  const candidates = sample.helpers.shuffle([...new Set(staff)].filter(id =>
    people.get(id)?.enabledUser && !assigned.has(id) && sample.datatype.boolean(preferences.staffParents ?? familyDefaults.staffParents)));
  const compose = familyComposer(allocateAdult, preferences, stream(streams.composition), stream(streams.overlap), candidates);
  const familyIds = new Set(families.map(family => family.id));
  let ordinal = familyIds.size;
  function newFamily(position: StudentPosition, count?: number): Family {
    let id;
    do id = `family-${++ordinal}`; while (familyIds.has(id));
    if (count === undefined) return compose(id, [position]);
    const { studentId } = position;
    const adultIds = Array.from({ length: count }, allocateAdult);
    return {
      id, composition: count === 1 ? "singleParent" : count === 2 ? "twoSharedParents" : undefined, studentIds: [studentId], adultIds,
      relationships: adultIds.map(adultId => ({ studentId, adultId, role: "parent", relationship: "parent", guardian: true }))
    };
  }

  return (position: StudentPosition, student: User, fixedName: boolean, input: Pick<StudentInput, "family" | "parentsPerStudent">) => {
    const { family: choice, parentsPerStudent } = input;
    let selected: Family | undefined;
    if (choice?.strategy === "existing") {
      selected = families.find(family => family.id === choice.familyId);
      if (!selected) return;
    } else if (parentsPerStudent === undefined && choice?.strategy !== "new" &&
      selection.datatype.boolean(preferences.existingFamilyProbability ?? groupingDefaults.existingFamilyProbability)) {
      const candidates = families.filter(item => item.studentIds.length > 0 && item.studentIds.length < (preferences.maxChildren ?? familyDefaults.maxChildren) &&
        item.adultIds.length <= (preferences.maxAdults ?? familyDefaults.maxAdults));
      if (candidates.length) selected = selection.helpers.arrayElement(candidates);
    }

    const { studentId } = position;
    people.set(studentId, student);
    if (selected) {
      // Follow one sibling's actual links. A union could confer another child's guardian or stepparent.
      const sibling = people.get(selected.studentIds[0]!);
      if (!sibling) return;
      if (!fixedName) student.familyName = sibling.familyName;
      const template = selected.relationships.filter(row => row.studentId === sibling.sourcedId);
      if (template.some(row => !row.role)) return;
      const links = template.map(pair => ({ ...pair, studentId }));
      selected.studentIds.push(studentId);
      selected.relationships.push(...links);
      return links;
    }

    const family = newFamily(position, parentsPerStudent);
    const reserved = new Set(fixedName ? [studentId] : []);
    for (const id of family.adultIds) {
      if (people.has(id)) reserved.add(id);
      else people.set(id, createAdult(id, names));
    }
    assignSurnames(family, people, reserved, preferences, names);
    families.push(family);
    return family.relationships;
  };
}
