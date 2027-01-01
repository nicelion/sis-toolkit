import assert from "node:assert/strict";
import { it } from "vitest";
import { createOneRoster } from "../../src/index.js";
import { referenceCases } from "../official-fixtures.js";
import { filenames } from "./samples.js";

const cases = await referenceCases();
const strict = createOneRoster({ version: "1.2" });
assert.equal(cases.length, 1347);

for (const format of ["zip", "csv"] as const) {
  const inputs = cases.map(c => ({
    id: c.id, input: c[format], names: new Set(c.csv.map(f => f.name)), baseline: strict.validate(c[format])
  }));
  for (const file of filenames) {
    it(`requires ${file} independently across all original ${format} inputs`, () => {
      const api = createOneRoster({ version: "1.2", requiredFiles: [file] });
      let present = 0;
      for (const { id, input, names, baseline } of inputs) {
        const result = api.validate(input);
        if (names.has(file)) {
          present++;
          assert.deepEqual(result, baseline, id);
        } else {
          assert.equal(result.valid, false, id);
          const required = result.diagnostics.filter(d => d.code === "required_file");
          assert.deepEqual(required.map(d => [d.file, d.severity]), [[file, "error"]], id);
          assert.deepEqual(result.diagnostics.filter(d => d.code !== "required_file"), baseline.diagnostics, id);
        }
      }
      assert.ok(present > 0 && present < inputs.length);
    }, 30000);
  }
}
