---
slug: /library/migration
sidebar_position: 9
---

# Migrate from the dataset API

The configured API replaces the old dataset functions and the separate bulk helpers. Update your imports and the CSV files you exchange together. Older exports with legacy columns need to be regenerated or mapped to the [current file layouts](./files.md).

## Replace the entry points

Create an instance with `const api = createOneRoster({ version: "1.2" })`. Import `createOneRoster` and CSV types from `@nicelion/oneroster`. For synthetic rosters, install `@nicelion/oneroster-generator` and [migrate the configuration](../../oneroster-generator/docs/index.md#migrate-the-generator-and-harness).

| Previous call | Replacement |
| --- | --- |
| `parseOneRosterCsv`, `parseOneRosterZip`, `parseOneRosterDirectory`, `parseOneRoster12BulkZip` | [`api.parse(input)`](./reading.md) |
| `validateOneRosterDataset` | [`api.validate({ files })`](./validation.md) |
| `createOneRosterZip`, `createOneRoster12BulkZip` | [`api.write({ files }, "zip")`](./writing.md) |
| `writeOneRosterZip` | Write the successful result's `data` to disk with [Node's filesystem API](./writing.md#save-a-zip). |
| `generateOneRosterDataset` | [`generateFileSet(config, options)`](../../oneroster-generator/docs/index.md) |

Check `result.valid` before accessing `result.data`. Read warnings as well as errors from `result.diagnostics`. ZIP bytes and Node paths now return a result synchronously. Continue to await a browser `File` or `Blob`.

## Adapt object storage downloads

For a storage SDK that returns a response with a stream body, extract the ZIP bytes before calling the parser. This example accepts an SDK body with a byte conversion method.

```ts
import { createOneRoster } from "@nicelion/oneroster";

const api = createOneRoster({ version: "1.2", requiredFiles: ["users.csv"] });

export async function importDownload(response: {
  Body?: { transformToByteArray(): Promise<Uint8Array> }
}) {
  if (!response.Body) throw new Error("The download has no body");
  const bytes = await response.Body.transformToByteArray();
  return api.parse(bytes);
}
```

## Update your mappings

1. Replace top-level dataset arrays with filename keys such as `data.files["users.csv"]?.rows`. A missing key means the file was omitted. Read the effective mode on each file.
2. Move role assignments into `roles.csv`. Use `primaryOrgSourcedId` for the primary organization and [join roles by user ID](./records.md) for all memberships.
3. Pass ordinary values in an `AuthoredFileSet`. Use booleans for flags, numbers for scores, and arrays for lists. Keep textual identifiers as strings. Let the writer build the manifest.
4. Test a complete bulk import first. For partial updates, decide when your application can provide a [receiver snapshot](./deltas.md). Review unresolved references before applying changes.

If you used the local ingestion harness, the new snapshot format starts with `districts-v2.sqlite`. The previous database stays in place. See the [harness guide](../../../apps/web/docs/index.md) for the local workflow.
