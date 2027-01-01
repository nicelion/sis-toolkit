import type { SchoolConfig, GeneratorDiagnostic } from "./config.js";
import { resolveFamilyRole, type FamilySettings, type Family } from "./families.js";

export function explicitFamilies(settings: FamilySettings): Family[] {
  return (settings.explicit ?? []).map(({ id, composition, students, adults, relationships }) => ({
    id, composition,
    studentIds: students.map(student => student.sourcedId),
    adultIds: adults.map(adult => "ref" in adult ? adult.ref : adult.sourcedId),
    relationships: relationships.map(link => ({ ...link, role: resolveFamilyRole(link, settings.relationshipRoles)! }))
  }));
}

// Place reservations before planning courses so grade eligibility uses the same positions.
export function reserveFamilies(settings: FamilySettings, schools: SchoolConfig[],
  defaults: { counts: { students: number }; grades: string[] }, diagnostics: GeneratorDiagnostic[],
  studentGrades: (string[] | undefined)[]) {
  if (!settings.explicit?.length) return;
  function fail(path: string, message: string, code = "conflicting_input") {
    diagnostics.push({ severity: "error", path, message, code });
  }
  if (settings.mode !== "realistic") {
    fail("families.explicit", "Choose realistic mode to reserve families.");
    return;
  }
  const ids = new Set<string>();
  const adults = new Set<string>();
  const users = new Set<string>();
  for (const school of schools) {
    for (const group of [school.overrides?.teachers, school.overrides?.admins]) {
      for (const staff of group ?? []) if (staff.sourcedId) adults.add(staff.sourcedId);
    }
    for (const group of Object.values(school.overrides ?? {})) {
      for (const person of group ?? []) if (person.sourcedId) users.add(person.sourcedId);
    }
  }
  for (const family of settings.explicit) {
    for (const adult of family.adults) if ("sourcedId" in adult) adults.add(adult.sourcedId);
  }
  const slots = schools.map((school, i) => {
    const grades = school.grades ?? defaults.grades;
    const count = studentGrades[i]?.length ?? school.counts?.students ?? defaults.counts.students;
    const occupied = new Set(school.overrides?.students?.map(item => item.index));
    const free = new Map<string, number[]>();
    for (let index = count - 1; index >= 0; index--) {
      if (occupied.has(index)) continue;
      const grade = studentGrades[i]?.[index] ?? grades[index % grades.length]!;
      if (!free.has(grade)) free.set(grade, []);
      free.get(grade)!.push(index);
    }
    return free;
  });
  settings.explicit.forEach((family, i) => {
    const path = `families.explicit[${i}]`;
    if (ids.has(family.id)) fail(path + ".id", "Choose a unique family ID.");
    ids.add(family.id);
    const members = new Set<string>();
    family.adults.forEach((adult, j) => {
      const field = path + `.adults[${j}]`;
      const id = "ref" in adult ? adult.ref : adult.sourcedId;
      if ("ref" in adult) {
        if (!adults.has(id)) fail(field + ".ref", "Reference an adult defined in this district.", "missing_reference");
      } else {
        if (users.has(id)) fail(field + ".sourcedId", "Choose a unique user ID or reference an existing adult.");
        users.add(id);
      }
      if (members.has(id)) fail(field, "List each adult only once per family.");
      members.add(id);
    });
    const students = new Set(family.students.map(student => student.sourcedId));
    const pairs = new Set<string>();
    family.relationships.forEach((link, j) => {
      const field = path + `.relationships[${j}]`;
      if (!students.has(link.studentId)) fail(field + ".studentId", "Choose a student in this family.", "missing_reference");
      if (!members.has(link.adultId)) fail(field + ".adultId", "List this adult in the family.", "missing_reference");
      const pair = JSON.stringify([link.studentId, link.adultId]);
      if (pairs.has(pair)) fail(field, "Supply one relationship per student and adult.");
      pairs.add(pair);
      if (!resolveFamilyRole(link, settings.relationshipRoles)) {
        fail(field + ".relationship", "Map the relationship in relationshipRoles or supply an explicit role.", "invalid_relationship");
      }
    });
    family.students.forEach(({ schoolIndex, schoolSettingsId: _identity, ...student }, j) => {
      const field = path + `.students[${j}]`;
      if (users.has(student.sourcedId)) fail(field + ".sourcedId", "Choose a unique student ID.");
      users.add(student.sourcedId);
      const school = schools[schoolIndex];
      const index = slots[schoolIndex]?.get(student.grade)?.pop();
      if (!school || index === undefined) {
        if (!school) fail(field + ".schoolIndex", "Choose a zero-based school index in this district.", "unknown_school");
        else fail(field + ".grade", "Choose a grade with an unreserved student position at this school.", "invalid_placement");
        return;
      }
      school.overrides ??= {};
      school.overrides.students ??= [];
      school.overrides.students.push({ index, ...student });
    });
  });
}
