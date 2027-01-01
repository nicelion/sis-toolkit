import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { afterAll, describe, expect, it } from "vitest";
import { createOneRoster as fromSource, type CsvInput, type CsvValidation } from "../src/index.js";
import { referenceCases } from "./official-fixtures.js";

const strict = process.env.STRICT_CONFORMANCE === "true";
// The dedicated command builds first. Ordinary Vitest runs also work on a clean checkout.
const createOneRoster: typeof fromSource = strict
  ? createRequire(import.meta.url)("@nicelion/oneroster").createOneRoster
  : fromSource;
const standalone = createOneRoster({ version: "1.2" });
const receiver = createOneRoster({ version: "1.2", receiverSnapshot: { files: {} } });
const cases = await referenceCases();

// These lists track regressions only. The strict run uses the official labels directly.
// Review any change, including a newly matching case, in docs/csv-conformance.md.
const reviewedDifferences = new Set([
  "ICd306", "ICd309", "ICd312", "ICd314", "ICd318",
  "IOb212", "IOb213", "IOb231", "IOb243", "IOd212", "IOd213", "IOd231", "IOd243",
  "VCb101", "VCd101", "VOb006", "VOb007", "VOb120", "VOb124", "VOd120", "VOd124", "VRb155", "VRd155"
]);
const receiverDependent = new Set([
  "ICd301", "ICd310", "ICd311", "ICd315", "ICd316", "ICd321", "ICd322", "ICd323", "ICd324",
  "IOd208", "IOd209", "IOd210", "IOd211", "IOd216", "IOd217", "IOd228", "IOd229", "IOd230",
  "IOd234", "IOd235", "IOd238", "IOd239", "IOd246",
  "IRd210", "IRd211", "IRd212", "IRd217", "IRd218", "IRd234", "IRd235", "IRd236", "IRd245",
  "IRd246", "IRd250", "IRd253", "IRd254", "IRd259", "IRd262"
]);

it("loads the complete 1EdTech CSV 1.2.1 distribution", () => {
  expect(new Set(cases.map(c => c.id)).size).toBe(1347);
  expect(cases.filter(c => c.valid)).toHaveLength(276);
  expect(cases.filter(c => !c.valid)).toHaveLength(1071);
  expect(cases.reduce((sum, c) => sum + c.csv.length, 0)).toBe(15262);
});

function verdict({ valid, diagnostics, referenceCheck }: CsvValidation) {
  return { valid, diagnostics, referenceCheck };
}

function check(api: typeof standalone, input: CsvInput) {
  const result = api.parse(input);
  expect(api.validate(input)).toEqual(verdict(result));
  return result;
}

describe("1EdTech CSV 1.2.1", () => {
  const report: object[] = [];
  let differences = 0;
  let external = 0;

  for (const { area, id, valid, zip, csv } of cases) {
    it(`${area} ${id} (${valid ? "valid" : "invalid"})`, () => {
      const zipped = check(standalone, zip);
      const loose = check(standalone, csv);
      expect(loose.valid).toBe(zipped.valid);
      if (zipped.valid && loose.valid) {
        expect(loose.data).toEqual(zipped.data);
        const output = standalone.write(zipped.data);
        expect(output.valid && standalone.parse(output.data).valid).toBe(true);
      }

      // A missing external delta target is only provably absent with known receiver state.
      const zipResult = valid ? zipped : check(receiver, zip);
      const csvResult = valid ? loose : check(receiver, csv);
      expect(csvResult.valid).toBe(zipResult.valid);
      const needsReceiver = zipped.valid && !zipResult.valid;
      if (needsReceiver) {
        external++;
        for (const result of [zipResult, csvResult]) {
          expect(result.diagnostics.some(d => d.code === "missing_reference")).toBe(true);
        }
      }
      if (!zipped.valid) expect(zipResult.valid).toBe(false);

      // The official parent folder is the sole source of the expected verdict.
      const differs = zipResult.valid !== valid;
      if (differs) differences++;
      if (strict) {
        report.push({
          id, area, expectedValid: valid, files: csv.map(file => file.name),
          zip: verdict(zipResult), csv: verdict(csvResult),
          standaloneValid: zipped.valid
        });
        expect.soft(zipResult.valid, `ZIP: ${JSON.stringify(zipResult.diagnostics)}`).toBe(valid);
        expect.soft(csvResult.valid, `loose CSVs: ${JSON.stringify(csvResult.diagnostics)}`).toBe(valid);
      } else {
        expect(differs, "difference from 1EdTech label").toBe(reviewedDifferences.has(id));
        expect(needsReceiver, "requires receiver state").toBe(receiverDependent.has(id));
      }
    });
  }

  afterAll(() => {
    console.log(`1EdTech 1.2.1: ${differences} label differences, ${external} receiver-dependent cases`);
    if (strict) {
      mkdirSync("tmp", { recursive: true });
      writeFileSync("tmp/conformance-results.json", JSON.stringify(report, null, 2) + "\n");
    }
  });
});
