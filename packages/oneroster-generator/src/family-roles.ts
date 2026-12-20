import { activeOn } from "./assignments.js";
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
  roles.push({ ...row, beginDate: date });
}
