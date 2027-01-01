import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { createOneRoster } from "@nicelion/oneroster";
import * as esm from "@nicelion/oneroster-generator";

// Node 20.0 cannot parse import attributes or load bare JSON imports.
assert.doesNotMatch(readFileSync(new URL("../dist/index.js", import.meta.url), "utf8"), /from ["'][^"']+\.json["']/);
const require = createRequire(import.meta.url);
const example = require("../examples/transfer.json");
const api = createOneRoster({ version: "1.2" });
for (const entry of [esm, require("@nicelion/oneroster-generator")]) {
  assert.equal("generateOneRosterFileSet" in entry, false);
  assert.deepEqual(entry.simulationVersions, {
    generator: require("../package.json").version,
    csvBinding: require("@nicelion/oneroster/package.json").version,
    faker: require("@faker-js/faker/package.json").version
  });
  const replay = entry.runSimulation(example);
  assert.equal(replay.valid, true);
  assert.deepEqual(replay.data.mismatches, []);
  assert.equal(entry.resolveConfig({}).valid, true);
  assert.equal(entry.generateFileSet({ schoolCount: 0 }).valid, true);
  const baseline = entry.generateBaseline({ schoolCount: 0 });
  assert.equal(baseline.valid, true);
  const district = entry.createDistrict({ schoolCount: 0 });
  assert.deepEqual(district.data.current, baseline.data);
  const reopened = entry.openDistrict(JSON.parse(JSON.stringify(baseline.data)));
  assert.deepEqual(reopened.data.current, baseline.data);
  const result = entry.generateFileSet({ seed: 42 }, { files: ["orgs"] });
  assert.equal(result.valid, true);
  const zip = api.write(result.data, "zip");
  assert.equal(zip.valid, true);
  const parsed = api.parse(zip.data);
  assert.equal(parsed.valid, true);
  assert.equal(parsed.data.files["orgs.csv"].rows.length, 3);
  const fixture = entry.createInvalidExport(zip.data, [
    { kind: "duplicateId", file: "orgs.csv", sourcedId: parsed.data.files["orgs.csv"].rows[0].sourcedId }
  ]);
  assert.equal(fixture.valid, true);
  assert.equal(api.parse(fixture.data.artifact).valid, false);
}
