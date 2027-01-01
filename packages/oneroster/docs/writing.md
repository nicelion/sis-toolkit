---
slug: /library/writing
sidebar_position: 5
---

# Write CSVs and ZIPs

Build an `AuthoredFileSet` from ordinary TypeScript values. Choose a mode for each included file and supply at least one row. The writer validates the entire set before emitting anything, then generates the manifest, headers, quoting, and blank cells.

## Publish a user with a school role

The three files below form a complete bulk exchange. The user's primary organization and the role both reference the same school. The role has its own ID, so another assignment can refer to the same user without duplicating the user record.

```ts
import { createOneRoster, type AuthoredFileSet } from "@nicelion/oneroster";

const roster: AuthoredFileSet = {
  manifest: { "source.systemName": "Lake SIS", "source.systemCode": "LAKE" },
  files: {
    "orgs.csv": {
      mode: "bulk",
      rows: [{ sourcedId: "002", type: "school", name: "East School" }]
    },
    "users.csv": {
      mode: "bulk",
      rows: [{
        sourcedId: "user-7",
        enabledUser: true,
        username: "student7",
        givenName: "Sam",
        familyName: "Lee",
        primaryOrgSourcedId: "002",
        userIds: [{ type: "LDAP", id: "0007" }],
        grades: ["09"],
        "metadata.campus": "East"
      }]
    },
    "roles.csv": {
      mode: "bulk",
      rows: [{
        sourcedId: "role-7",
        userSourcedId: "user-7",
        orgSourcedId: "002",
        roleType: "primary",
        role: "student"
      }]
    }
  }
};

const api = createOneRoster({ version: "1.2" });
const output = api.write(roster);
if (!output.valid) throw new Error(JSON.stringify(output.diagnostics));

for (const file of output.data) {
  console.log(file.name, file.content.length);
}
```

The result contains four entries, including `manifest.csv`. Each `content` is a CSV string. The writer declares the three supplied files as `bulk` and the other 18 as `absent`. The two optional source properties identify your system. You can omit `manifest` entirely.

Use strings for identifiers to preserve leading zeroes. Supply lists as arrays and optional scalars as `undefined` or leave them out. Put custom text in trailing `metadata.*` columns using literal keys. Where a vocabulary allows extensions, prefix custom values with `ext:`, for example `ext:technicalCollege` as an organization type.

## Save a ZIP

In Node.js, write the returned bytes to disk. Pass the `roster` from the previous example to `saveRoster` or supply your own file set.

```ts
import { writeFileSync } from "node:fs";
import { createOneRoster, type AuthoredFileSet } from "@nicelion/oneroster";

export function saveRoster(roster: AuthoredFileSet, path: string) {
  const api = createOneRoster({ version: "1.2" });
  const zip = api.write(roster, "zip");
  if (zip.valid) writeFileSync(path, zip.data);
  return zip;
}
```

In a browser, pass the returned `Uint8Array` to your upload or download code. If a retry must send identical bytes, keep the original ZIP. Writing a second time can change archive metadata.

## Re-export a parsed exchange

Pass the successful parse's `data` directly to `write`. This is useful when a receiver accepts loose CSVs but your supplier sends a ZIP.

```ts
import { createOneRoster } from "@nicelion/oneroster";

export function unpackForDelivery(bytes: Uint8Array) {
  const api = createOneRoster({ version: "1.2" });
  const parsed = api.parse(bytes);
  if (!parsed.valid) throw new Error(JSON.stringify(parsed.diagnostics));
  return api.write(parsed.data);
}
```

Review input warnings before delivery. The writer uses the effective file modes and regenerates the declarations. Original quoting, line endings, and incorrect manifest hints can change. For an exact copy, retain the uploaded bytes.
