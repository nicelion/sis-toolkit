---
slug: /library/deltas
sidebar_position: 6
---

# Check bulk and delta references

Choose a mode per file. A single exchange can contain a bulk list of organizations and a delta of users. All rows within one file must use the same mode.

| Mode | Row fields | Where references must resolve |
| --- | --- | --- |
| `bulk` | Omit `status` and `dateLastModified` when authoring. The CSV cells are blank. | Inside the supplied file set |
| `delta` | Supply `active` or `tobedeleted` and a UTC timestamp with milliseconds. | Inside the supplied set or in the receiver's existing records |

For a parsed file, use `file.mode` to decide how to process the rows. For example, if `manifest["file.orgs"]` says `bulk` but all valid organization rows are timestamped changes, the parser returns `mode: "delta"` and a `mode_mismatch` warning. An authored mode that contradicts its rows fails with `invalid_mode`.

## Check a school rename

The district with ID `001` was imported last week. Today's update changes school `002` and points to the same district. Sending the school alone is enough for a delta. The following example checks the same change three ways.

```ts
import { createOneRoster, type AuthoredFileSet } from "@nicelion/oneroster";

const rename: AuthoredFileSet = {
  files: {
    "orgs.csv": {
      mode: "delta",
      rows: [{
        sourcedId: "002",
        name: "East Academy",
        type: "school",
        parentSourcedId: "001",
        status: "active",
        dateLastModified: "2026-09-01T14:30:00.000Z"
      }]
    }
  }
};

const standalone = createOneRoster({ version: "1.2" });
const known = createOneRoster({
  version: "1.2",
  receiverSnapshot: { files: { "orgs.csv": { rows: [{ sourcedId: "001" }] } } }
});
const empty = createOneRoster({ version: "1.2", receiverSnapshot: { files: {} } });

for (const api of [standalone, known, empty]) {
  const check = api.validate(rename);
  console.log(check.referenceCheck, check.valid, check.diagnostics.map(d => d.code));
}
// standalone true  ["unresolved_reference"]
// receiver   true  []
// receiver   false ["missing_reference"]
```

Omitting the snapshot means you have no evidence about external targets. Passing an empty snapshot asserts that the receiver has no targets. A warning on a standalone check means the receiver still needs to resolve the reference.

## Supply a receiver snapshot

Use the `data` from a successful parse of the receiver's current roster, an authored file set, or just IDs grouped by filename as above. The package indexes the IDs when you call `createOneRoster`. Create a new instance when the receiver data changes.

The snapshot can confirm that a target exists. It cannot establish the dates or type of an external record. For example, to check enrollment dates against class terms, include the classes and academic sessions in the exchange. Validate the full resulting roster separately when testing a sequence of changes.

## End an assignment or remove a record

- For a role or enrollment that ends on a date, send an `active` row with the original `sourcedId`, an exclusive `endDate`, and the modification timestamp. An end date of `2026-10-01` makes September 30 the last day of the assignment.
- For an explicit removal, use `status: "tobedeleted"`. Include the modification timestamp and the other required fields for that file. Omitting the row from a delta leaves it unchanged.

The package checks and writes changes you supply. Your application decides which records changed, applies them to stored data, and tracks the receiver's import outcome.
