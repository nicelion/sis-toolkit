---
slug: /library
sidebar_label: TypeScript library
sidebar_position: 1
---

# TypeScript library

Use `@nicelion/oneroster` to read a district's OneRoster CSV export, check it before importing records, or publish data from your own application. The package supports all 21 data files in the [OneRoster CSV Binding 1.2.1](https://www.imsglobal.org/spec/oneroster/v1p2/bind/csv/) in Node.js and browsers.

## Install

Use Node.js 20 or later for Node applications. In a browser project, import the same package name through your bundler.

```sh
pnpm add @nicelion/oneroster
```

## Try a complete exchange

This example runs in memory. It creates a district and one school, writes a ZIP, then reads the school back. You can run it without a sample file or a connection to a student information system.

```ts
import { createOneRoster } from "@nicelion/oneroster";

const api = createOneRoster({ version: "1.2", requiredFiles: ["orgs.csv"] });
const zip = api.write({
  files: {
    "orgs.csv": {
      mode: "bulk",
      rows: [
        { sourcedId: "001", name: "Lake District", type: "district" },
        { sourcedId: "002", name: "East School", type: "school", parentSourcedId: "001" }
      ]
    }
  }
}, "zip");

if (!zip.valid) throw new Error(JSON.stringify(zip.diagnostics));

const result = api.parse(zip.data);
if (!result.valid) throw new Error(JSON.stringify(result.diagnostics));

const school = result.data.files["orgs.csv"]?.rows.find(row => row.type === "school");
console.log(school?.name, school?.parentSourcedId); // East School 001
```

The exchange version is `"1.2"` even though the binding revision is 1.2.1. The writer adds `manifest.csv` and declares which files it included. The school's parent ID points to the district in the same file. Remove the district row and the writer reports `missing_reference` before creating any bytes.

## Choose an operation

[Configure `createOneRoster()`](./create-one-roster.md) once for each integration. The guide shows every setting in one annotated example. Each returns `valid`, `diagnostics`, and `referenceCheck`. Check `valid` before reading `data`.

| Goal | Operation | Successful output |
| --- | --- | --- |
| [Import an exchange](./reading.md) | `api.parse(input)` | A manifest and [typed rows by filename](./records.md) |
| [Check an upload or your own records](./validation.md) | `api.validate(input)` | A verdict and diagnostics only |
| [Publish CSVs](./writing.md) | `api.write(fileSet)` | Named CSV strings including the manifest |
| [Publish a ZIP](./writing.md#save-a-zip) | `api.write(fileSet, "zip")` | A `Uint8Array` ready to save or send |

If you need the records, call `parse` directly. Both `parse` and `write` already validate their input.

## Next steps

- [Browse the API reference](./api/index.md) for function signatures, overloads, options, and exported types.
- [Check a delta against receiver records](./deltas.md) when an upload refers to data already imported.
- [Generate a synthetic roster](../../oneroster-generator/docs/index.md) for repeatable integration tests.
- [Find the supported files](./files.md) for Rostering, Resources, and Gradebook.
- [Migrate an existing integration](./migration.md) from the earlier dataset API.
