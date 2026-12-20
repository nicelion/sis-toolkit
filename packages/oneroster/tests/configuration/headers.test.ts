import assert from "node:assert/strict";
import { describe, expect, it } from "vitest";
import { createOneRoster, type ValidationRules } from "../../src/index.js";
import { referenceCases } from "../official-fixtures.js";
import { flags } from "./options.js";
import { filenames, samples, variant } from "./samples.js";

const cases = await referenceCases();
const strict = createOneRoster({ version: "1.2" });
let total = 0;
let protectedHeaders = 0;

for (const file of filenames) {
  const [id, ...specific] = samples[file];
  const sample = cases.find(c => c.id === id);
  assert.ok(sample?.valid, id);
  const original = strict.parse(sample.zip, { includeCsv: true });
  assert.ok(original.valid, id);
  const preview = original.data.csv!.find(f => f.name === file)!;
  const mandatory = new Set(["sourcedId", "status", "dateLastModified", ...specific]);
  for (const key of mandatory) assert.ok(preview.headers.includes(key), file + " " + key);
  total += preview.headers.length;
  protectedHeaders += mandatory.size;

  describe(`${id} ${file}`, () => {
    for (const [index, field] of preview.headers.entries()) {
      const missing = variant(sample.zip, preview, cells => cells.filter((_, i) => i !== index));
      if (mandatory.has(field)) {
        it(`protects ${field} in both maps and with all compatibility options enabled`, () => {
          for (const rule of ["requiredHeaders", "parseHeaders"]) {
            expect(() => createOneRoster({
              version: "1.2", validationRules: { [file]: { [rule]: { [field]: false } } }
            })).toThrow(`Cannot disable mandatory header ${field} in ${file}`);
          }
          const api = createOneRoster<ValidationRules>({
            version: "1.2", allowUnorderedHeaders: true, ignoreUnknownHeaders: true, allowMissingOptionalHeaders: true
          });
          expect(api.validate(missing).diagnostics).toContainEqual(
            expect.objectContaining({ file, code: "invalid_header", severity: "error" })
          );
        });
        continue;
      }

      for (const required of flags) for (const parse of flags) {
        it(`${field} required=${required} parse=${parse}`, () => {
          const api = createOneRoster<ValidationRules>({
            version: "1.2",
            // Set the opposite global policy so both override directions are exercised.
            allowMissingOptionalHeaders: required,
            validationRules: { [file]: {
              requiredHeaders: { [field]: required },
              parseHeaders: { [field]: parse }
            } }
          });
          const result = api.parse(sample.zip, { includeCsv: true });
          assert.ok(result.valid, JSON.stringify(result.diagnostics));
          assert.deepEqual(result.data.csv, original.data.csv);
          const expected = original.data.files[file]!.rows.map(row => {
            const copy = { ...row };
            if (!parse) Reflect.deleteProperty(copy, field);
            return copy;
          });
          assert.deepEqual(result.data.files[file]!.rows, expected);
          const skipped = result.diagnostics.filter(d => d.code === "header_skipped");
          expect(skipped).toMatchObject(parse ? [] : [{ file, field, record: 1, severity: "warning" }]);
          const output = api.write(result.data, "zip");
          assert.ok(output.valid, JSON.stringify(output.diagnostics));
          const roundTrip = strict.parse(output.data, { includeCsv: true });
          assert.ok(roundTrip.valid);
          const restored = roundTrip.data.csv!.find(f => f.name === file)!;
          assert.deepEqual(restored.headers, preview.headers);
          if (parse) {
            assert.deepEqual(roundTrip.data.files[file]!.rows, expected);
          } else {
            assert.ok(restored.rows.every(row => row[index] === ""));
          }

          const omitted = api.parse(missing, { includeCsv: true });
          expect(omitted.valid).toBe(!required);
          if (omitted.valid) {
            expect(omitted.diagnostics).toContainEqual(expect.objectContaining({
              file, field, code: "missing_optional_header", severity: "warning", record: 1
            }));
            expect(omitted.data.csv!.find(f => f.name === file)!.headers).not.toContain(field);
            if (!parse) for (const row of omitted.data.files[file]!.rows) expect(row).not.toHaveProperty(field);
          } else {
            expect(omitted.diagnostics).toContainEqual(expect.objectContaining({ file, code: "invalid_header" }));
          }
        });
      }
    }
  });
}

it("covers all 21 data files and their 205 standard columns", () => {
  expect(filenames).toHaveLength(21);
  expect(total).toBe(205);
  expect(protectedHeaders).toBe(129);
});
