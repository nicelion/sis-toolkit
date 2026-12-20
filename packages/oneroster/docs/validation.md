---
slug: /library/validation
sidebar_position: 4
---

# Validate a file set

Use `validate` to decide whether to accept an upload or to check records before a user publishes them. If you also need typed rows or output files, use the diagnostics from `parse` or `write` directly.

See [Configure `createOneRoster()`](./create-one-roster.md) for all settings and defaults in one annotated example.

## Require the files your application needs

A manifest alone can signal that there are no updates. A full roster import may require users and enrollments even when the exchange would otherwise be valid.

```ts
import { createOneRoster } from "@nicelion/oneroster";

const exchange = createOneRoster({ version: "1.2" });
const roster = createOneRoster({
  version: "1.2",
  requiredFiles: ["users.csv", "enrollments.csv"]
});

const noUpdates = exchange.write({ files: {} });
if (!noUpdates.valid) throw new Error(JSON.stringify(noUpdates.diagnostics));

console.log(exchange.validate(noUpdates.data).valid); // true
const check = roster.validate(noUpdates.data);
console.log(check.valid); // false
console.log(check.diagnostics.map(d => [d.code, d.file]));
// [["required_file", "users.csv"], ["required_file", "enrollments.csv"]]
```

`requiredFiles` applies to reads and writes. Every supplied file is still checked. Use a separate configuration for partial deltas if the sender can omit unchanged files. An unsupported version throws a `RangeError` when you create the API.

## Configure individual headers

Use `requiredFiles` to require a file and `validationRules` to control individual
columns inside it. A rule applies only when the file is supplied. Every supplied
file is still checked.

For example, a district requires `email` in its user file, accepts files without
`phone`, and discards the `password` column's contents.

```ts
import { createOneRoster, type NamedCsv } from "@nicelion/oneroster";

const reader = createOneRoster({
  version: "1.2",
  requiredFiles: ["users.csv"],
  validationRules: {
    "users.csv": {
      requiredHeaders: { email: true, phone: false },
      parseHeaders: { password: false }
    }
  }
});

export function readUsers(files: NamedCsv[]) {
  const result = reader.parse(files);
  if (!result.valid) throw new Error(JSON.stringify(result.diagnostics));
  return result.data.files["users.csv"]!.rows;
}
```

Each setting defaults to `true`. The example still requires a `password` header.
To allow it to be absent too, add `password: false` to `requiredHeaders`.
Requiring an optional header still allows blank cells. Check business requirements
such as a nonempty email in your application after parsing.

| `requiredHeaders` | `parseHeaders` | Behavior for an optional column |
| --- | --- | --- |
| `true` | `true` | Require the header and validate the values. |
| `true` | `false` | Require the header and discard the values. |
| `false` | `true` | Validate values when present. Treat an omitted column as blank. |
| `false` | `false` | Accept omission and exclude the field from parsed rows. |

With `allowMissingOptionalHeaders: true`, unspecified optional headers may be
absent. Explicit `requiredHeaders` entries take precedence, so `email: true`
still requires the email column. Use exact standard names. The factory rejects
unknown rules and attempts to disable mandatory fields, including `status` and
`dateLastModified`. Manifest and metadata columns cannot be configured here.

### What happens to discarded values?

- For CSV and ZIP input, `parse` and `validate` report `header_skipped` once for each
  supplied column disabled by `parseHeaders`. Allowed omissions produce
  `missing_optional_header`. Both warnings identify the field on record 1.
- CSV syntax and row widths are still checked. Skipped cells bypass decoding,
  field validation, and dependent checks such as resolving that field's references
  or comparing `subjects` with `subjectCodes`. A successful result only covers the
  checks that ran.
- Parsed rows omit skipped keys, including lists. Inline rules preserve the
  inferred row type. For reusable rules, use `as const satisfies ValidationRules`.
- **Previews retain raw values, including passwords.** Leave `includeCsv` off
  when you do not need the original cells.
- Authored records and exports still undergo full validation. Exports restore
  standard columns with blank cells for discarded values. If only one of two
  paired lists was retained, restore the other or clear both before writing.

## Accept reordered headers

By default, `parse` and `validate` reject columns outside the order required by
[OneRoster CSV Binding §3](https://www.imsglobal.org/spec/oneroster/v1p2/bind/csv/#csv-format).
If a supplier moves columns together with their values, set `allowUnorderedHeaders: true`
for that integration. The reader matches each cell to the header above it.

This example puts `type` before `name` in `orgs.csv` and uses the writer to generate the manifest.

```ts
import { createOneRoster } from "@nicelion/oneroster";

const strict = createOneRoster({ version: "1.2" });
const supplier = createOneRoster({ version: "1.2", allowUnorderedHeaders: true });
const files = strict.write({
  files: {
    "orgs.csv": {
      mode: "bulk",
      rows: [{ sourcedId: "001", type: "district", name: "Lake District" }]
    }
  }
});
if (!files.valid) throw new Error(JSON.stringify(files.diagnostics));

const input = files.data.map(file => file.name === "orgs.csv"
  ? { name: file.name, content:
      "sourcedId,status,dateLastModified,type,name,identifier,parentSourcedId\n" +
      "001,,,district,Lake District,,\n" }
  : file);

console.log(strict.validate(input).valid); // false
const result = supplier.parse(input, { includeCsv: true });
if (!result.valid) throw new Error(JSON.stringify(result.diagnostics));
console.log(result.diagnostics[0]?.code); // unordered_headers
console.log(result.data.files["orgs.csv"]?.rows[0]?.name); // Lake District

const corrected = supplier.write(result.data);
if (corrected.valid) console.log(strict.validate(corrected.data).valid); // true
```

Each reordered file, including `manifest.csv`, produces one warning on record 1.
The CSV preview preserves the supplied order. Both loose CSV and ZIP exports use
the standard order. A successful import with this warning still means the original
file violated the binding's order rule.

With this option alone, all standard headers must appear exactly once, including those for optional values.
Case must match, and `metadata.*` columns must follow the standard columns in data
files. Row widths, values, and references are still checked. If a supplier moved
only the labels, two text fields could be swapped without a validation error.
Confirm that the values moved with their headers before enabling this option.

## Ignore unknown headers

By default an extra column such as `buildingCode` causes an `invalid_header` error.
Set `ignoreUnknownHeaders: true` when you can discard those values. This applies
to CSV columns in data files and the manifest. Unknown filenames, manifest properties,
and extra fields in authored records still fail validation.

For example, a district might supply this `orgs.csv` alongside its manifest.

```csv
sourcedId,buildingCode,status,dateLastModified,name,type,identifier,parentSourcedId,metadata.zone
002,B17,,,East School,school,,,North
```

Pass the full exchange to the reader. Check `field` on each warning to see which
column was ignored. Both `parse` and `validate` report one warning per ignored
column on record 1, regardless of the number of rows.

```ts
import { createOneRoster, type NamedCsv } from "@nicelion/oneroster";

const api = createOneRoster({ version: "1.2", ignoreUnknownHeaders: true });

export function readDistrict(files: NamedCsv[]) {
  const result = api.parse(files, { includeCsv: true });
  for (const issue of result.diagnostics) {
    if (issue.code === "unknown_header_ignored") {
      console.warn(issue.file, issue.field); // orgs.csv buildingCode
    }
  }
  if (!result.valid) throw new Error(JSON.stringify(result.diagnostics));

  const preview = result.data.csv?.find(file => file.name === "orgs.csv");
  console.log(preview?.rows[0]?.[1]); // B17 for the example above
  const school = result.data.files["orgs.csv"]?.rows[0];
  console.log(school?.["metadata.zone"]); // North
  return api.write(result.data); // Keeps metadata.zone and drops buildingCode
}
```

**Ignored values are lost on re-export.** They remain in the optional CSV preview
in their original positions, so treat the preview as sensitive input. To retain a
custom field through re-export, ask the supplier to use a trailing column such as
`metadata.buildingCode`.

## Allow missing optional headers

By default, even an optional field needs a column. A blank `identifier` cell is
valid in `orgs.csv`, but removing the column causes an `invalid_header` error.
If a supplier leaves out the entire column, their file might look like this.

```csv
sourcedId,status,dateLastModified,name,type,parentSourcedId
001,,,Lake District,district,
002,,,East School,school,001
```

Enable `allowMissingOptionalHeaders` for that supplier. Pass the CSV together
with its manifest. Both `parse` and `validate` report one `missing_optional_header`
warning per omitted column on record 1.

```ts
import { createOneRoster, type NamedCsv } from "@nicelion/oneroster";

const reader = createOneRoster({ version: "1.2", allowMissingOptionalHeaders: true });

export function normalizeDistrict(files: NamedCsv[]) {
  const result = reader.parse(files, { includeCsv: true });
  if (!result.valid) throw new Error(JSON.stringify(result.diagnostics));
  for (const issue of result.diagnostics) {
    if (issue.code === "missing_optional_header") {
      console.warn(issue.file, issue.field); // orgs.csv identifier
    }
  }
  const school = result.data.files["orgs.csv"]?.rows[1];
  console.log(school?.identifier); // undefined
  console.log(school?.parentSourcedId); // "001"
  return reader.write(result.data);
}
```

Omitted fields behave like blank cells. Optional scalars read as `undefined`
and optional lists as `[]`. The CSV preview keeps the original columns.
CSV and ZIP exports restore the full standard header with blank cells for
omitted fields. Required columns and both manifest headers must remain present.
Keep `status` and `dateLastModified` even in bulk files, where their cells are blank.

## Combine header options

Each option defaults to `false`. Enable only the options the supplier needs.

| Supplier's columns | Options to enable |
| --- | --- |
| Complete and in standard order | None |
| Extra vendor columns | `ignoreUnknownHeaders` |
| Reordered standard columns | `allowUnorderedHeaders` |
| Missing optional columns | `allowMissingOptionalHeaders` |
| Reordered columns with optional columns omitted | `allowUnorderedHeaders` and `allowMissingOptionalHeaders` |
| Extra vendor columns with optional columns omitted | `ignoreUnknownHeaders` and `allowMissingOptionalHeaders` |

**Check for misspellings before re-exporting.** With the last combination,
`identifer` produces an `unknown_header_ignored` warning and the absent
`identifier` produces a `missing_optional_header` warning. The export loses
the misspelled column's values.

The reader checks the relative order of the remaining standard columns unless
you enable `allowUnorderedHeaders`. Blank or duplicate headers and misplaced
metadata still fail. Each row must match the supplied header width, including
ignored columns. CSV quoting, field values, and references are still checked.

## Locate a broken reference

This school names a parent district that the bulk exchange omits.

```ts
import { createOneRoster } from "@nicelion/oneroster";

const api = createOneRoster({ version: "1.2" });
const check = api.validate({
  files: {
    "orgs.csv": {
      mode: "bulk",
      rows: [
        { sourcedId: "002", type: "school", name: "East School", parentSourcedId: "001" }
      ]
    }
  }
});

for (const d of check.diagnostics) {
  console.log(d.severity, d.code, d.file, d.record, d.field);
}
// error missing_reference orgs.csv 2 parentSourcedId
```

Add the district with `sourcedId: "001"` to the same file, as in the [first example](./index.md). A receiver snapshot cannot supply a missing bulk reference.

## Interpret diagnostics

An error makes `valid` false. A warning can accompany a successful result. Check the whole `diagnostics` array since several files or fields can have issues at once.

Use `code` for program logic and `message` for a readable explanation. Each diagnostic includes `file`. When available, `record` counts the header as 1 and a quoted multiline row as one record. `field` identifies the column. Messages omit raw cell values. Keep uploaded filenames and any preview data in mind when deciding what to log.

| Code | What to check |
| --- | --- |
| `read_error`, `invalid_zip` | Verify the path is readable or pass the original ZIP bytes. |
| `missing_file`, `undeclared_file` | Match the manifest declarations to the files actually supplied. |
| `required_file` | Check the integration's required list, even if the manifest declares the file absent. |
| `invalid_header`, `invalid_width` | Check column case and order, trailing metadata, quoting, and blank cells. |
| `unordered_headers` | The reader accepted reordered columns by name. Verify the supplier moved each column's values with its header. |
| `unknown_header_ignored` | Check `field` for the column name and confirm it is safe to omit from exports. |
| `empty_file` | Provide at least one row or omit the file and declare it absent. |
| `missing_role` | Include a role for each bulk user. |
| `invalid_reference_type` | Check the target's kind. For example, a class must point to a school. |
| `incomplete_mode`, `mixed_modes` | Check both processing fields on every row in that file. |
| `mode_mismatch` | Inspect the effective mode and correct the publisher's manifest hint. |
| `unresolved_reference`, `missing_reference` | Determine whether the reference must resolve locally or can use [receiver records](./deltas.md). |
