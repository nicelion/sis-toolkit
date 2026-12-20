import { mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createOneRoster } from "@nicelion/oneroster";
import { generateFileSet } from "@nicelion/oneroster-generator";
import { expect, it } from "vitest";
import { runCli } from "../src/cli.js";

it("preserves file overrides when selecting a CLI preset and matches seeded API records", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "cli-families-"));
  const out = path.join(dir, "district.zip");
  const file = path.join(dir, "profile.json");
  const config = {
    seed: 48, schools: [{ counts: { students: 12 } }],
    families: { mode: "realistic" as const, metadata: { ids: true }, staffParents: 0 }
  };
  await writeFile(file, JSON.stringify(config));
  const args = ["generate", "--config", file, "--out", out, "--family-preset"];
  expect(await runCli([...args, "minimal"])).toBe(0);
  const csv = createOneRoster({ version: "1.2" });
  const expected = generateFileSet({ ...config, families: { ...config.families, preset: "minimal" } });
  if (!expected.valid) throw Error(JSON.stringify(expected.diagnostics));
  const zip = csv.write(expected.data, "zip");
  if (!zip.valid) throw Error(JSON.stringify(zip.diagnostics));
  expect(csv.parse(out)).toEqual(csv.parse(zip.data));
  expect(await runCli([...args, "unknown"])).toBe(1);
});
