import type { AuthoredFileSet } from "@nicelion/oneroster";
import type { Family, FamilySettings } from "./families.js";

const labels = "metadata.familyRelationships";
const ids = "metadata.familyIds";

function projection(families: Family[]) {
  const memberships = new Map<string, string[]>();
  const relationships = new Map<string, Map<string, string>>();
  for (const family of families) {
    for (const id of [...family.studentIds, ...family.adultIds]) {
      const list = memberships.get(id) ?? [];
      list.push(family.id);
      memberships.set(id, list);
    }
    for (const id of family.studentIds) relationships.set(id, new Map());
    for (const pair of family.relationships) {
      if (pair.relationship) relationships.get(pair.studentId)!.set(pair.adultId, pair.relationship);
    }
  }
  return { memberships, relationships };
}

export function matchesFamilyMetadata(roster: AuthoredFileSet, families: Family[], options: FamilySettings["metadata"]) {
  if (!options) return true;
  const { memberships, relationships } = projection(families);
  for (const user of roster.files["users.csv"]?.rows ?? []) {
    const list = memberships.get(user.sourcedId);
    const pairs = relationships.get(user.sourcedId);
    if (options.ids && list && user[ids] !== JSON.stringify(list)) return false;
    if (options.relationships && pairs && user[labels] !== JSON.stringify(Object.fromEntries(pairs))) return false;
  }
  return true;
}

export function writeFamilyMetadata(roster: AuthoredFileSet, families: Family[], options: FamilySettings["metadata"]) {
  if (!options) return;
  const { memberships, relationships } = projection(families);
  for (const user of roster.files["users.csv"]?.rows ?? []) {
    const list = memberships.get(user.sourcedId);
    const pairs = relationships.get(user.sourcedId);
    if (options.ids && list) user[ids] = JSON.stringify(list);
    if (options.relationships && pairs) user[labels] = JSON.stringify(Object.fromEntries(pairs));
  }
}

function decode(value: unknown): unknown {
  if (typeof value !== "string") return null;
  try { return JSON.parse(value); } catch { return null; }
}

function readLabels(value: unknown): Map<string, string> | undefined {
  const parsed = decode(value);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return;
  const pairs = new Map<string, string>();
  for (const [id, label] of Object.entries(parsed)) {
    if (!id || typeof label !== "string" || !label) return;
    pairs.set(id, label);
  }
  return pairs;
}

/** Only explicit IDs establish boundaries. Unassigned links and labels stay on the roster. */
export function importFamilies(roster: AuthoredFileSet): Family[] | undefined {
  const families = new Map<string, Family>();
  const students = new Set(roster.files["roles.csv"]?.rows.filter(row => row.role === "student").map(row => row.userSourcedId));
  const users = roster.files["users.csv"]?.rows ?? [];
  const contacts = new Map(users.map(user => [user.sourcedId, new Set(user.agentSourcedIds)]));
  for (const user of users) {
    const value = user[ids];
    if (!value) continue;
    const memberships = decode(value);
    const student = students.has(user.sourcedId);
    if (!Array.isArray(memberships) || new Set(memberships).size !== memberships.length ||
        (student && memberships.length > 1)) return;
    for (const id of memberships) {
      if (typeof id !== "string" || !id) return;
      const family: Family = families.get(id) ?? { id, studentIds: [], adultIds: [], relationships: [] };
      (student ? family.studentIds : family.adultIds).push(user.sourcedId);
      families.set(id, family);
    }
  }
  const byStudent = new Map<string, Family>();
  for (const family of families.values()) {
    for (const id of family.studentIds) byStudent.set(id, family);
  }
  for (const user of users) {
    const studentId = user.sourcedId;
    const pairs = user[labels] ? readLabels(user[labels]) : new Map<string, string>();
    if (!pairs || (user[labels] && !students.has(studentId))) return;
    const linked = (adultId: string) => contacts.get(studentId)?.has(adultId) || contacts.get(adultId)?.has(studentId);
    for (const adultId of pairs.keys()) if (!linked(adultId)) return;
    const family = byStudent.get(studentId);
    if (!family) continue;
    for (const adultId of family.adultIds) {
      if (linked(adultId)) family.relationships.push({ studentId, adultId, relationship: pairs.get(adultId) });
    }
  }
  return [...families.values()];
}

/** Repair labels even on imports without known family boundaries and temporary bulk omissions. */
export function repairLabels(roster: AuthoredFileSet, previous: string, next?: string) {
  for (const user of roster.files["users.csv"]?.rows ?? []) {
    if (!user[labels]) continue;
    const pairs = readLabels(user[labels]);
    const label = pairs?.get(previous);
    if (!pairs || !label) continue;
    pairs.delete(previous);
    if (next) pairs.set(next, label);
    user[labels] = JSON.stringify(Object.fromEntries(pairs));
  }
}

export function repairMembership(families: Family[] | undefined, previous: string, next?: string) {
  function repair(ids: string[]) {
    return next ? ids.map(id => id === previous ? next : id) : ids.filter(id => id !== previous);
  }
  for (const family of families ?? []) {
    family.studentIds = repair(family.studentIds);
    family.adultIds = repair(family.adultIds);
    family.relationships = family.relationships.filter(pair => {
      if (pair.adultId !== previous && pair.studentId !== previous) return true;
      if (!next) return false;
      if (pair.adultId === previous) pair.adultId = next;
      if (pair.studentId === previous) pair.studentId = next;
      return true;
    });
  }
}
