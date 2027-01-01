type UserChange = "transfer" | "placement" | "enrollment-change" | "staff-change" | "advance"
  | "departure" | "enable" | "access" | "replacement" | "email" | "username"
  | "deleted" | "membership-removed" | `left-school:${string}` | `changed-school:${string}`;

type AssignmentChange = "staff-role-change" | "placement-role" | "continue" | "change-source";

export class Conflicts {
  private readonly users = new Map<string, Set<UserChange>>();
  readonly replacements = new Map<string, string>();
  readonly assignments = new Set<`${AssignmentChange}:${string}`>();

  user(id: string) {
    const existing = this.users.get(id);
    if (existing) return existing;
    const changes = new Set<UserChange>();
    this.users.set(id, changes);
    return changes;
  }

  replace(id: string, replacement: string) {
    // Selections can still refer to the source revision. Share all checks across both IDs.
    this.replacements.set(id, replacement);
    this.users.set(replacement, this.user(id).add("replacement"));
  }

  blocksDeparture(id: string) {
    const changes = this.user(id);
    const incompatible: UserChange[] = ["transfer", "placement", "enrollment-change", "staff-change",
      "advance", "departure", "enable", "replacement", "deleted", "membership-removed"];
    return incompatible.some(change => changes.has(change));
  }
}
