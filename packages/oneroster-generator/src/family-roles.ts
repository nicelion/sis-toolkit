import { activeOn, assignmentId, endAssignment } from "./assignments.js";
import type { OperationContext } from "./scenario.js";
import type { Snapshot } from "./snapshot.js";
import { createRole } from "./engine.js";
import type { FamilyRelationship } from "./families.js";

type Role = ReturnType<typeof createRole>;

/** Keep staff primacy and dated history when a new pair requires an adult assignment. */
export function ensureFamilyRole(roles: Role[], adultId: string, school: string,
  role: NonNullable<FamilyRelationship["role"]>, date: string | undefined, allocate: (id: string) => string) {
  const active = roles.filter(row => row.userSourcedId === adultId && row.orgSourcedId === school &&
    (date ? activeOn(row, date) : !row.endDate));
  if (active.some(row => row.role === role)) return;
  const row = createRole(adultId, role, school, undefined, undefined, allocate);
  if (active.some(row => row.roleType === "primary")) row.roleType = "secondary";
  // The CSV binding counts ended primaries too.
  else if (date) {
    for (const old of roles) {
      if (old.userSourcedId === adultId && old.orgSourcedId === school && old.roleType === "primary"
        && old.endDate && old.endDate <= date) old.roleType = "secondary";
    }
  }
  const added = { ...row, beginDate: date };
  roles.push(added);
  return added;
}

function roleKey(adult: string, school: string, role: string) {
  return JSON.stringify([adult, school, role]);
}

function requirements(snapshot: Snapshot, date: string) {
  const schools = new Map<string, string[]>();
  for (const row of snapshot.roster.files["roles.csv"]?.rows ?? []) {
    if (row.role !== "student" || !activeOn(row, date)) continue;
    const memberships = schools.get(row.userSourcedId) ?? [];
    memberships.push(row.orgSourcedId);
    schools.set(row.userSourcedId, memberships);
  }
  const required = new Map<string, { adultId: string; school: string; role: NonNullable<FamilyRelationship["role"]> }>();
  for (const family of snapshot.families ?? []) {
    for (const { studentId, adultId, role } of family.relationships) {
      if (!role) continue;
      for (const school of schools.get(studentId) ?? [])
        required.set(roleKey(adultId, school, role), { adultId, school, role });
    }
  }
  return required;
}

/** Compare the whole scenario so siblings swapping schools keep their shared assignments. */
export function reconcileFamilyRoles(context: OperationContext) {
  const { source, draft, effectiveDate: date } = context;
  if (!source.families?.length && !draft.families?.length) return;
  const before = requirements(source, date);
  const after = requirements(draft, date);
  const roles = [...draft.roster.files["roles.csv"]?.rows ?? []];
  const assignments = new Map<string, Role[]>();
  const ended = new Set<string>();
  const active = new Set<string>();
  for (const row of roles) {
    const adult = row.userSourcedId;
    const rows = assignments.get(adult) ?? [];
    rows.push(row);
    assignments.set(adult, rows);
    if (!activeOn(row, date)) continue;
    const key = roleKey(adult, row.orgSourcedId, row.role);
    if (before.has(key) && !after.has(key)) {
      if (!endAssignment(context, row)) return;
      ended.add(adult);
    } else active.add(adult);
  }
  for (const adult of ended) {
    const rows = assignments.get(adult)!;
    for (const old of rows) {
      if (old.endDate !== date || old.roleType !== "primary") continue;
      const next = rows.find(row => row.orgSourcedId === old.orgSourcedId && activeOn(row, date));
      if (next) {
        old.roleType = "secondary";
        next.roleType = "primary";
      }
    }
  }
  for (const [key, { adultId, school, role }] of after) {
    if (before.has(key)) continue;
    const rows = assignments.get(adultId) ?? [];
    const added = ensureFamilyRole(rows, adultId, school, role, date,
      () => assignmentId(context, "role", school, adultId + "-" + school + "-" + role));
    if (added) roles.push(added);
    assignments.set(adultId, rows);
    active.add(adultId);
  }
  if (roles.length > (draft.roster.files["roles.csv"]?.rows.length ?? 0))
    draft.roster.files["roles.csv"] = { mode: "bulk", rows: roles };
  for (const user of draft.roster.files["users.csv"]?.rows ?? []) {
    if (ended.has(user.sourcedId) && !active.has(user.sourcedId)) user.enabledUser = false;
  }
}
