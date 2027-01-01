---
slug: /library/reading
sidebar_position: 2
---

# Read ZIPs and loose CSVs

Pass the entire exchange to `parse`, including `manifest.csv`. The library checks the file inventory, decodes the rows, and resolves references across files before returning data.

By default, standard columns must appear in the order defined by the binding. To accept a supplier's reordered columns with a warning, see [Accept reordered headers](./validation.md#accept-reordered-headers). If the supplier leaves out columns for optional values, see [Allow missing optional headers](./validation.md#allow-missing-optional-headers).
If the supplier adds custom columns, see [Ignore unknown headers](./validation.md#ignore-unknown-headers).

| Input | Node.js | Browser | How to call |
| --- | --- | --- | --- |
| ZIP path or extracted directory path | Yes | No | `api.parse(path)` |
| ZIP bytes as `Uint8Array` or `ArrayBuffer` | Yes | Yes | `api.parse(bytes)` |
| Named CSV entries | Yes | Yes | `api.parse(entries)` |
| ZIP upload with an `arrayBuffer()` method, such as a `File` or `Blob` | Yes | Yes | `await api.parse(upload)` |

The same input rules apply to `validate`. Paths, bytes, and named entries are synchronous. If you fetched a ZIP, pass the bytes from `await response.arrayBuffer()` after checking the HTTP response.

## Read from disk in Node.js

This importer needs both users and their roles. Use the same function for a ZIP path such as `"./district.zip"` or a directory such as `"./unpacked"`.

```ts
import { createOneRoster } from "@nicelion/oneroster";

const api = createOneRoster({
  version: "1.2",
  requiredFiles: ["users.csv", "roles.csv"]
});

export function summarize(path: string) {
  const result = api.parse(path);
  for (const issue of result.diagnostics) {
    console.log(issue.severity, issue.code, issue.file, issue.record);
  }
  if (!result.valid) return;

  const users = result.data.files["users.csv"];
  return { mode: users?.mode, count: users?.rows.length };
}
```

Keep the manifest and data files at the root of the ZIP or directory. Remove extra files such as `.DS_Store`. A string input is a filesystem path, so pass raw CSV text in named entries instead.

## Read a browser upload

Add a file picker and a place to show the result.

```html
<input id="roster" type="file" accept=".zip" />
<output id="summary"></output>
```

Run this module after those elements exist. The selected ZIP stays in the browser.

```ts
import { createOneRoster } from "@nicelion/oneroster";

const api = createOneRoster({ version: "1.2" });
const picker = document.querySelector<HTMLInputElement>("#roster")!;
const summary = document.querySelector<HTMLOutputElement>("#summary")!;

picker.addEventListener("change", async () => {
  const file = picker.files?.[0];
  if (!file) return;

  const result = await api.parse(file);
  summary.textContent = result.valid
    ? `Data files: ${Object.keys(result.data.files).length}`
    : result.diagnostics.map(d => `${d.file}: ${d.message}`).join(" · ");
});
```

## Combine loose CSVs in memory

Use one entry per file. Keep the original filenames so the parser can identify duplicates and nested paths. A string contains decoded CSV text. A byte array contains UTF-8 CSV data, optionally with a byte order mark.

```ts
import { createOneRoster, type NamedCsv } from "@nicelion/oneroster";

export function readOrganizations(manifestText: string, orgBytes: Uint8Array) {
  const entries: NamedCsv[] = [
    { name: "manifest.csv", content: manifestText },
    { name: "orgs.csv", content: orgBytes }
  ];
  const api = createOneRoster({ version: "1.2" });
  return api.parse(entries, { includeCsv: true });
}
```

For this pair, the manifest must declare `file.orgs` as `bulk` or `delta` and the other 20 files as `absent`. If you have records but no manifest, [let the writer create it](./writing.md).

## Preview the original cells

With `includeCsv: true`, a successful parse also provides `result.data.csv`. Each entry has a `name`, ordered `headers`, and `rows` of string cells. The manifest appears alongside the data files in input order. A blank cell is `""` and a list such as `"09,10"` occupies one cell.

Use these cells for a table preview and [typed rows](./records.md) for application logic. The preview contains roster data and may include credentials. Limit which columns you display or log.
