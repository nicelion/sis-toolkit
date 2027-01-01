---
slug: /library/records
sidebar_position: 3
---

# Work with typed records

A successful parse returns a `ParsedFileSet`. Its `manifest` holds the publisher's declarations. Its `files` contains only the data files that arrived. Each file has a processing `mode` and an array of `rows` specific to its filename.

## Find a user's roles

A user can have several roles, including roles at different schools. Match `roles.csv` to `users.csv` by user ID and to `orgs.csv` by organization ID. This example looks up a user in a bulk roster and keeps each assignment's dates.

```ts
import type { ParsedFileSet, RecordId } from "@nicelion/oneroster";

export function assignments(roster: ParsedFileSet, username: string) {
  const { files } = roster;
  const user = files["users.csv"]?.rows.find(row => row.username === username);
  if (!user) return [];

  const names = new Map<RecordId<"orgs">, string>();
  for (const org of files["orgs.csv"]?.rows ?? []) {
    names.set(org.sourcedId, org.name);
  }

  return (files["roles.csv"]?.rows ?? [])
    .filter(row => row.userSourcedId === user.sourcedId)
    .map(row => ({
      organization: names.get(row.orgSourcedId) ?? row.orgSourcedId,
      role: row.role,
      primary: row.roleType === "primary",
      from: row.beginDate,
      until: row.endDate
    }));
}
```

`primaryOrgSourcedId` identifies a user's primary organization. A role describes what the person does at an organization. To find the classes that person attends or teaches, join `enrollments.csv` on `userSourcedId` and then `classes.csv` on `classSourcedId`.

The example returns all matching assignments, including historical ones. To select an assignment on a date, include the start date and exclude the end date. Treat an omitted boundary as open. A partial [delta](./deltas.md) may omit unchanged assignments altogether.

## Understand cell conversions

| CSV field | Parsed value | Example |
| --- | --- | --- |
| `sourcedId` and references | Strings branded by record kind | `"00123"` keeps its leading zeroes |
| `beginDate`, `dateLastModified` | Branded date or timestamp strings | `"2026-09-01"`, `"2026-09-01T12:00:00.000Z"` |
| `enabledUser` | Boolean | `false` |
| `score` | Number | `9.5` |
| `grades` | Array of strings | `["09", "10"]` |
| `userIds` | Array of external IDs | `[{ type: "LDAP", id: "00123" }]` |
| `scoreScaleValue` | Array of mappings | `[{ left: "A", right: "90-100" }]` |
| Blank optional scalar or blank list | Missing value or empty array | `undefined` or `[]` |

A branded ID is still a string at runtime. TypeScript catches a lookup such as `names.get(user.sourcedId)` because the map expects an organization ID. Use ordinary strings when [authoring records](./writing.md). The parser adds the brands after validation.

## Derive a row type

Index into the public file set type to keep a helper in sync with the package. `NonNullable` removes the possibility that the whole file was omitted.

```ts
import type { ParsedFileSet } from "@nicelion/oneroster";

type User = NonNullable<ParsedFileSet["files"]["users.csv"]>["rows"][number];

export function displayName(user: User) {
  return [
    user.preferredGivenName ?? user.givenName,
    user.preferredFamilyName ?? user.familyName
  ].join(" ");
}
```

Use the same pattern with `AuthoredFileSet` for code that builds input rows. For vendor-specific columns, use the literal column name, such as `user["metadata.campus"]`.
