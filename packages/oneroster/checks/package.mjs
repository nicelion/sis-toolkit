import assert from "node:assert/strict";
import { createRequire } from "node:module";
import * as esm from "@nicelion/oneroster";

const browser = process.execArgv.includes("--conditions=browser");
const entries = browser ? [esm] : [esm, createRequire(import.meta.url)("@nicelion/oneroster")];
for (const entry of entries) {
  assert.deepEqual(Object.keys(entry).sort(), ["createOneRoster"]);
  const api = entry.createOneRoster({ version: "1.2" });
  const zip = api.write({
    files: { "orgs.csv": { mode: "bulk", rows: [{ sourcedId: "1", type: "district", name: "Lake" }] } }
  }, "zip");
  assert.equal(zip.valid, true);
  const parsed = await api.parse(new Blob([zip.data]));
  assert.equal(parsed.valid, true);
  assert.equal(parsed.data.files["orgs.csv"].rows.length, 1);
}
