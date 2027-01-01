import type { AuthoredFileSet } from "@nicelion/oneroster";
import { resolveFamilyRole, type Family, type FamilyRelationship, type FamilySettings } from "./families.js";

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

function* metadataEntries(roster: AuthoredFileSet, families: Family[], options: FamilySettings["metadata"]) {
  const { memberships, relationships } = projection(families);
  const users = roster.files["users.csv"]?.rows ?? [];
  const contacts = new Map(users.map(user => [user.sourcedId, new Set(user.agentSourcedIds)]));
  for (const user of users) {
    const list = memberships.get(user.sourcedId);
    const pairs = relationships.get(user.sourcedId);
    if (list && options?.ids)
      yield { user, key: ids, value: JSON.stringify(list) } as const;
    if (pairs && options?.relationships) {
      // A contact may have a label without known membership in this family.
      for (const [id, label] of readLabels(user[labels]) ?? [])
        if (!pairs.has(id) && (user.agentSourcedIds?.includes(id) || contacts.get(id)?.has(user.sourcedId))) pairs.set(id, label);
      yield { user, key: labels, value: JSON.stringify(Object.fromEntries(pairs)) } as const;
    }
  }
}

export function matchesFamilyMetadata(roster: AuthoredFileSet, families: Family[], options: FamilySettings["metadata"]) {
  if (!options) return true;
  for (const { user, key, value } of metadataEntries(roster, families, options))
    if (user[key] !== value) return false;
  return true;
}

export function writeFamilyMetadata(roster: AuthoredFileSet, families: Family[], options: FamilySettings["metadata"]) {
  // Imported extensions remain part of the exchange even without generation flags.
  const users = roster.files["users.csv"]?.rows ?? [];
  const enabled = {
    ids: options?.ids || users.some(user => user[ids]),
    relationships: options?.relationships || users.some(user => user[labels])
  };
  if (!enabled.ids && !enabled.relationships) return;
  for (const { user, key, value } of metadataEntries(roster, families, enabled)) user[key] = value;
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
export function importFamilies(roster: AuthoredFileSet, mappings?: FamilySettings["relationshipRoles"]): Family[] | undefined {
  const families = new Map<string, Family>();
  const students = new Set<string>();
  const schools = new Map<string, Set<string>>();
  const assignments = new Map<string, Set<FamilyRelationship["role"]>>();
  for (const { role, userSourcedId, orgSourcedId, endDate } of roster.files["roles.csv"]?.rows ?? []) {
    if (role === "student") students.add(userSourcedId);
    if (endDate) continue;
    if (role === "student") {
      const memberships = schools.get(userSourcedId) ?? new Set<string>();
      schools.set(userSourcedId, memberships.add(orgSourcedId));
    } else if (role === "parent" || role === "guardian" || role === "relative") {
      const key = JSON.stringify([userSourcedId, orgSourcedId]);
      const roles = assignments.get(key) ?? new Set<FamilyRelationship["role"]>();
      assignments.set(key, roles.add(role));
    }
  }
  function suppliedRole(studentId: string, adultId: string, relationship?: string) {
    const candidates = new Set<FamilyRelationship["role"]>();
    for (const school of schools.get(studentId) ?? [])
      for (const role of assignments.get(JSON.stringify([adultId, school])) ?? []) candidates.add(role);
    if (candidates.size === 1) return [...candidates][0];
    const role = resolveFamilyRole({ relationship }, mappings);
    if (role && candidates.has(role) && role === resolveFamilyRole({ relationship, guardian: true }, mappings)) return role;
  }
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
      if (!linked(adultId)) continue;
      const relationship = pairs.get(adultId);
      family.relationships.push({ studentId, adultId, relationship, role: suppliedRole(studentId, adultId, relationship) });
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
