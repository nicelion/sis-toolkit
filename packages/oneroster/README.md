# @nicelion/oneroster

Read, validate and write all 21 Rostering, Resources and Gradebook data files from the [OneRoster CSV Binding 1.2.1](https://www.imsglobal.org/spec/oneroster/v1p2/bind/csv/). The Manifest declares version `1.0` and OneRoster version `1.2`.

```sh
pnpm add @nicelion/oneroster
```

## Read a file set

```ts
import { createOneRoster } from "@nicelion/oneroster";

const api = createOneRoster({ version: "1.2", requiredFiles: ["users.csv"] });
const result = api.parse("./district.zip"); // Node also accepts a directory path
for (const issue of result.diagnostics) {
  console.log(issue.severity, issue.code, issue.file, issue.record, issue.field, issue.message);
}
if (result.valid) {
  console.log(result.data.manifest["file.users"]);
  const users = result.data.files["users.csv"];
  console.log(users?.mode, users?.rows[0]?.primaryOrgSourcedId);
}
```

Omit `requiredFiles` to allow a Manifest alone. Every supplied file is checked. If valid rows disagree with a Manifest mode hint, the file's `mode` reflects the rows and the original hint remains in `manifest`. Mixed modes within one file are errors.

In Node and browsers, pass ZIP bytes (`Uint8Array` or `ArrayBuffer`) or a list of named CSVs including the Manifest. Each entry has a `name` and UTF-8 `content` (string or Uint8Array). For a ZIP `File` or `Blob`, use `await api.parse(file)` or `await api.validate(file)`. Convert SDK-specific response bodies to bytes first.

For a preview, use `api.parse(input, { includeCsv: true })`. On success, `data.csv` lists the Manifest and data files in input order. Each entry includes `name`, `headers` and `rows` with string cells, preserving blank cells and comma-separated lists before conversion.

Header order is strict by default. If a supplier sends correctly named columns in a different order, use `createOneRoster({ version: "1.2", allowUnorderedHeaders: true })`. Both `parse` and `validate` report an `unordered_headers` warning for each affected file. With this option alone, all standard headers must still appear exactly once with the correct case, followed by any permitted metadata. Previews retain the original order and exports use the standard order.

Extra columns are rejected by default. Set `ignoreUnknownHeaders: true` independently to accept vendor columns such as `buildingCode`. Each ignored header produces an `unknown_header_ignored` warning with its name in `field`. Ignored values remain in CSV previews but are excluded from typed records and re-exports. To preserve vendor data on export, use a trailing `metadata.*` column instead.

Missing columns are rejected by default, even for optional values. Set `allowMissingOptionalHeaders: true` to treat omitted optional columns as blank and report a `missing_optional_header` warning for each one. Both manifest headers, required fields, `status`, and `dateLastModified` remain mandatory. See [examples and interactions with other header options](./docs/validation.md#allow-missing-optional-headers).

Use [per-file header rules](./docs/validation.md#configure-individual-headers) to control which optional columns must exist and which values to keep. Both checks default to `true`. This reader allows an absent phone column and discards passwords while still requiring the password header.

```ts
const reader = createOneRoster({
  version: "1.2",
  requiredFiles: ["users.csv"],
  validationRules: {
    "users.csv": {
      requiredHeaders: { phone: false },
      parseHeaders: { password: false }
    }
  }
});
```

Skipped columns produce a `header_skipped` warning and are omitted from typed rows. CSV previews still contain the original values.

`validate` accepts uploads and authored records. It returns `valid`, `diagnostics` and `referenceCheck`. Only successful `parse` and `write` results include `data`. Diagnostics count the header as record 1. The messages omit raw cell values.

## Author and publish records

```ts
import { createOneRoster, type AuthoredFileSet } from "@nicelion/oneroster";
import { writeFileSync } from "node:fs";

const district: AuthoredFileSet = {
  files: {
    "orgs.csv": {
      mode: "bulk",
      rows: [{ sourcedId: "001", type: "district", name: "Lake District" }]
    }
  }
};
const api = createOneRoster({ version: "1.2" });
const zip = api.write(district, "zip");
if (zip.valid) writeFileSync("district.zip", zip.data);
else console.error(zip.diagnostics);
```

Use `api.write(district)` for named CSV strings. You can pass a successful parse's `data` directly to either writer. Both validate first and generate the Manifest from emitted files and modes. Author IDs as ordinary strings. Parsed IDs are branded by record kind. Blank optional scalars become `undefined`, blank lists become `[]`, and compound values such as external user IDs become objects.

Bulk references must resolve in the same file set. Delta rows use `active` or `tobedeleted` and a modification timestamp. Standalone checks warn about external Delta references. Pass a known snapshot as `receiverSnapshot` to check them against receiver IDs. A missing target in both sources is then an error.

## Generate a synthetic roster

Install the separate generator with `pnpm add @nicelion/oneroster-generator`. The function and its configuration types now come from that package.

```ts
import { createOneRoster } from "@nicelion/oneroster";
import { generateFileSet } from "@nicelion/oneroster-generator";

const baseline = generateFileSet({ seed: 42 });
if (!baseline.valid) throw Error(JSON.stringify(baseline.diagnostics));
const delta = generateFileSet({ seed: 42 }, {
  mode: "delta",
  files: ["users", "enrollments"]
});
if (!delta.valid) throw Error(JSON.stringify(delta.diagnostics));
const api = createOneRoster({ version: "1.2", receiverSnapshot: baseline.data });
const result = api.write(delta.data, "zip");
```

The generator creates seven Rostering files by default. It uses a fixed timestamp in Delta mode. File selection happens after ID allocation. The example produces a partial synthetic export without computing a diff.

## Migrating

This release replaces the previous dataset API and dedicated bulk path. Configure once with `createOneRoster`, then use `parse`, `validate` and `write`. Replace dataset arrays with filename keys under `files`. Read user affiliations from `primaryOrgSourcedId` and separate `roles.csv` records. Create new synthetic exports with `generateFileSet`. The previous wire format and schema helpers have been retired.

## Test against the official 1EdTech files

From the repository root, `pnpm check` runs the library tests against both the original ZIPs and the loose CSVs in [1EdTech’s OneRoster 1.2.1 reference set](https://www.1edtech.org/standards/oneroster/conformance-testing). The repository includes the original archive under `tests/fixtures/1edtech/`. The tests verify its checksum and run offline. The npm package excludes the test files.

Run `pnpm --filter @nicelion/oneroster test:compatibility` to check the eight global header configurations, required files, and per-column rules. These tests also run in `pnpm check`. The [coverage guide](../../docs/csv-conformance.md#configuration-compatibility) distinguishes the original files from supplemental cases built in memory.

Run `pnpm --filter @nicelion/oneroster test:conformance` for a strict comparison of the built package with the official labels. This command currently fails on 23 [documented disagreements](../../docs/csv-conformance.md). The regular tests fail if the set of disagreements changes.
