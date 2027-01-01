---
slug: /library/create-one-roster
sidebar_label: Configure createOneRoster()
sidebar_position: 1.5
---

# Configure `createOneRoster()`

Call `createOneRoster()` once for each supplier whose files need different rules.
The returned object can [read exchanges](./reading.md) with `parse()`,
[check them](./validation.md) with `validate()`, and [publish CSVs or ZIPs](./writing.md)
with `write()`. The same configuration works in Node.js and browsers.

## Start with strict defaults

`version` is the only required setting. Start here if your supplier sends standard OneRoster files.

```ts
import { createOneRoster } from "@nicelion/oneroster";

const strict = createOneRoster({
  version: "1.2" // The exchange version for the OneRoster CSV 1.2.1 binding.
});
```

By default, the reader requires a manifest and checks every supplied file.
Standard headers must be complete, unique, correctly spelled, and in order.
An optional field can have a blank cell. Its column still needs to exist.

## All settings in one example

This district sends user updates with columns in different orders. It sometimes
adds a local column and leaves out optional columns. The receiving application
needs the email column, discards SMS numbers, and already knows school `SCH-01`.

```ts
import { createOneRoster } from "@nicelion/oneroster";

const api = createOneRoster({
  version: "1.2", // Required. The only supported exchange version.

  // Require these files on both import and export. Defaults to [].
  // Every other supplied file is still checked.
  requiredFiles: ["users.csv"],

  // The three switches below are independent. Each defaults to false.
  allowUnorderedHeaders: true,      // Match cells by header name when columns move.
  ignoreUnknownHeaders: true,       // Discard extra columns such as localCode.
  allowMissingOptionalHeaders: true, // Treat absent optional columns as blank.

  // Override the global defaults for a specific data file. Defaults to no overrides.
  validationRules: {
    "users.csv": { // Use the exact filename, including .csv.
      requiredHeaders: { // Control whether each column must appear.
        email: true, // Require this header even when other optional columns are absent.
        phone: false // Allow omission. Still read the phone number when supplied.
      },
      parseHeaders: { // Control whether to decode, validate, and return each field.
        email: true, // Keep email in the typed row. This is the default.
        sms: false   // Skip SMS values and omit the sms property from typed rows.
      }
    }
  },

  // Optional. Check external delta references against IDs the receiver already has.
  receiverSnapshot: {
    files: { // Group existing records by their OneRoster filename.
      "orgs.csv": {
        rows: [
          { sourcedId: "SCH-01" } // A user delta may reference this existing school.
        ]
      }
    }
  }
});
```

## Try the configuration

Append this example to the configuration above. It creates a user delta in memory,
writes a ZIP, and reads it back. The school ID resolves through `receiverSnapshot`,
so the ZIP can contain just the manifest and `users.csv`.

```ts
const zip = api.write({
  files: {
    "users.csv": {
      mode: "delta",
      rows: [{
        sourcedId: "U-12",
        status: "active",
        dateLastModified: "2026-09-01T12:00:00.000Z",
        enabledUser: true,
        username: "avery.lee",
        givenName: "Avery",
        familyName: "Lee",
        email: "avery@example.org",
        sms: "555-0100",
        primaryOrgSourcedId: "SCH-01"
      }]
    }
  }
}, "zip");
if (!zip.valid) throw new Error(JSON.stringify(zip.diagnostics));

// includeCsv is a per-call parse option. It defaults to false.
const result = api.parse(zip.data, { includeCsv: true });
if (!result.valid) throw new Error(JSON.stringify(result.diagnostics));

const user = result.data.files["users.csv"]!.rows[0]!;
console.log(user.email);  // avery@example.org
console.log("sms" in user); // false
console.log(result.diagnostics.map(d => d.code)); // ["header_skipped"]
```

**The original ZIP and CSV preview still contain the SMS number.** Header rules
apply when importing CSVs. The writer validates and includes the values you
give it. Writing `result.data` to a new ZIP restores the standard `sms` column
with blank cells because the parsed rows no longer contain those values.

## Choose which rules to enable

| If you need to… | Use |
| --- | --- |
| Reject a delivery without a particular file | [`requiredFiles`](./validation.md#require-the-files-your-application-needs) with [supported filenames](./files.md) |
| Accept moved columns | [`allowUnorderedHeaders`](./validation.md#accept-reordered-headers) |
| Discard vendor columns | [`ignoreUnknownHeaders`](./validation.md#ignore-unknown-headers) |
| Accept missing optional columns across all data files | [`allowMissingOptionalHeaders`](./validation.md#allow-missing-optional-headers) |
| Require or skip a particular column | [`validationRules`](./validation.md#configure-individual-headers) for that file |
| Resolve delta references to previously imported records | [`receiverSnapshot`](./deltas.md#supply-a-receiver-snapshot) |

### Header presence and parsing are independent

Both header maps default to `true` under strict settings. When
`allowMissingOptionalHeaders` is enabled, optional columns can be absent unless
you explicitly require them. Setting `parseHeaders.sms` to `false` alone still
requires the column under strict settings. Set `sms: false` in both maps to
allow omission and discard the values if supplied.

Requiring `email` checks that the header exists. If your application needs a
nonempty address on every user, check that after parsing. Mandatory fields,
`status`, and `dateLastModified` cannot be disabled. The factory throws on
invalid rule names or flags. File errors appear in the operation's diagnostics.

### An omitted snapshot differs from an empty one

Omit `receiverSnapshot` to get warnings for unresolved external delta references.
Pass `{ files: {} }` to reject every unresolved reference. With a populated
snapshot, the library checks the IDs when resolving delta references. Create a
new instance when the receiver's records change. Bulk references must always
resolve inside the exchange.

See the generated [function signature](./api/functions/createOneRoster.md),
[BindingOptions](./api/interfaces/BindingOptions.md), and
[ValidationRules](./api/type-aliases/ValidationRules.md) for the TypeScript types.
