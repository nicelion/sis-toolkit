import assert from "node:assert/strict";
import { it } from "vitest";
import { createOneRoster } from "../../src/index.js";
import { referenceCases } from "../official-fixtures.js";
import { options } from "./options.js";

const strict = createOneRoster({ version: "1.2" });
const cases = await referenceCases();
assert.equal(cases.length, 1347);

// Compare each format with its own baseline. ZIP entries and loose files can
// arrive in different orders, so their diagnostics need not be ordered alike.
for (const format of ["zip", "csv"] as const) {
  const originals = cases.map(c => ({ id: c.id, input: c[format], baseline: strict.parse(c[format]) }));
  for (const config of options) {
    it(`original ${format} inputs with ${JSON.stringify(config)}`, () => {
      const api = createOneRoster({ version: "1.2", ...config });
      let missing = 0;
      let reordered = 0;
      for (const { id, input, baseline } of originals) {
        const result = api.parse(input);
        // No original fixture is invalid solely because of a relaxable header.
        assert.equal(result.valid, baseline.valid, id);
        const warnings = result.diagnostics.filter(d =>
          d.code === "missing_optional_header" || d.code === "unordered_headers"
        );
        if (!warnings.length) {
          assert.deepEqual(result, baseline, id);
          continue;
        }
        for (const warning of warnings) {
          const sameFile = result.diagnostics.filter(d => d.file === warning.file && d.severity === "error");
          assert.equal(warning.severity, "warning", id);
          assert.equal(warning.record, 1, id);
          assert.ok(baseline.diagnostics.some(d => d.file === warning.file && d.code === "invalid_header"), id);
          if (warning.code === "missing_optional_header") {
            missing++;
            assert.ok(warning.field && sameFile.some(d => d.code === "invalid_width"), id);
          } else {
            reordered++;
            assert.ok(sameFile.length, id);
          }
        }
      }
      assert.equal(missing, config.allowMissingOptionalHeaders ? 152 : 0);
      assert.equal(reordered, config.allowUnorderedHeaders ? 45 : 0);
    }, 30000);
  }
}
