import { activeOn, assignmentId, endAssignment } from "./assignments.js";
import type { OperationContext } from "./scenario.js";
import type { Snapshot } from "./snapshot.js";
import { createRole } from "./engine.js";
import { assignmentKey, type FamilyAssignment } from "./families.js";

type Role = ReturnType<typeof createRole>;

/** Keep staff primacy and dated history when a new pair requires an adult assignment. */
export function ensureFamilyRole(roles: Role[], { adultId, school, role }: FamilyAssignment, date: string | undefined, allocate: (id: string) => string) {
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

function requirements(snapshot: Snapshot, date: string, replacements?: Map<string, string>) {
  const schools = new Map<string, string[]>();
  for (const row of snapshot.roster.files["roles.csv"]?.rows ?? []) {
    if (row.role !== "student" || !activeOn(row, date)) continue;
    const memberships = schools.get(row.userSourcedId) ?? [];
    memberships.push(row.orgSourcedId);
    schools.set(row.userSourcedId, memberships);
  }
  const unresolved = new Map<string, string[]>();
  const required = new Map<string, FamilyAssignment>();
  for (const family of snapshot.families ?? []) {
    for (const { studentId, adultId, role } of family.relationships) {
      if (!role) {
        const key = JSON.stringify([replacements?.get(studentId) ?? studentId, replacements?.get(adultId) ?? adultId]);
        unresolved.set(key, schools.get(studentId) ?? []);
        continue;
      }
      for (const school of schools.get(studentId) ?? []) {
        const assignment = { adultId: replacements?.get(adultId) ?? adultId, school, role };
        required.set(assignmentKey(assignment), assignment);
      }
    }
  }
  return { required, unresolved };
}

/** Compare the whole scenario so siblings swapping schools keep their shared assignments. */
export function reconcileFamilyRoles(context: OperationContext) {
  const { source, draft, effectiveDate: date } = context;
  if (!source.families?.length && !draft.families?.length) return;
  const { required: before, unresolved: prior } = requirements(source, date, context.conflicts.replacements);
  const { required: after, unresolved } = requirements(draft, date);
  for (const [pair, schools] of unresolved) {
    const previous = prior.get(pair);
    if (previous && (previous.length !== schools.length || schools.some(school => !previous.includes(school))))
      return context.fail("ambiguous_family_role", "Specify the adult’s role for this student before changing schools or ending attendance.");
  }
  // Creation must produce a valid intermediate bulk roster. Drop same-day provisional
  // assignments that lost their links before commit, without writing zero-day history.
  const roles = (draft.roster.files["roles.csv"]?.rows ?? []).filter(row => {
    if (!context.provisionalRoles.has(row.sourcedId)) return true;
    const role = row.role;
    if (role !== "guardian" && role !== "relative" && role !== "parent") return true;
    return after.has(assignmentKey({ adultId: row.userSourcedId, school: row.orgSourcedId, role }));
  });
  const assignments = new Map<string, Role[]>();
  const ended = new Set<string>();
  const active = new Set<string>();
  for (const row of roles) {
    const adult = row.userSourcedId;
    const rows = assignments.get(adult) ?? [];
    rows.push(row);
    assignments.set(adult, rows);
    if (!activeOn(row, date)) continue;
    const key = row.role === "parent" || row.role === "guardian" || row.role === "relative"
      ? assignmentKey({ adultId: adult, school: row.orgSourcedId, role: row.role }) : undefined;
    if (key && before.has(key) && !after.has(key)) {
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
    const added = ensureFamilyRole(rows, { adultId, school, role }, date,
      () => assignmentId(context, "role", school, adultId + "-" + school + "-" + role));
    if (added) roles.push(added);
    assignments.set(adultId, rows);
    active.add(adultId);
  }
  if (draft.roster.files["roles.csv"] || roles.length)
    draft.roster.files["roles.csv"] = { mode: "bulk", rows: roles };
  for (const user of draft.roster.files["users.csv"]?.rows ?? []) {
    if (ended.has(user.sourcedId) && !active.has(user.sourcedId)) user.enabledUser = false;
  }
}
