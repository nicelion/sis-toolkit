import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { familyReport, createDistrict } from "@nicelion/oneroster-generator";
import { runCli } from "../src/cli.js";

it("reports the same population as each full district even for partial ZIPs", async () => {
  const dir = await mkdtemp(join(tmpdir(), "family-report-"));
  const config = join(dir, "districts.json");
  const report = join(dir, "families.json");
  const districts = [1, 2].map(students => ({ schools: [{ counts: { students } }] }));
  await writeFile(config, JSON.stringify({ districts }));
  expect(await runCli(["generate", "--config", config, "--family-report", report,
    "--out", join(dir, "out.zip"), "--files", "orgs"])).toBe(0);
  const reports = JSON.parse(await readFile(report, "utf8"));
  expect(reports).toEqual(districts.map(district => {
    const result = createDistrict(district);
    if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
    return familyReport(result.data.current);
  }));
});
