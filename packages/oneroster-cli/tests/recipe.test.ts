import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createOneRoster } from "@nicelion/oneroster";
import { createGenerationRecipe, previewGeneration, replayGenerationRecipe } from "@nicelion/oneroster-generator";
import { expect, it, vi } from "vitest";
import { runCli } from "../src/cli.js";

it("exports the same placements and diagnostics from a reviewed recipe as TypeScript", async () => {
  const plan = previewGeneration({ seed: 57, scheduling: { level: "roster-only" },
    schools: [{ counts: { students: 8, teachers: 2 }, courses: [{ title: "Math", sections: 2 }] }] });
  if (!plan.valid) throw Error(JSON.stringify(plan.diagnostics));
  const recipe = createGenerationRecipe(plan.data, { courseIdentity: "persistent" });
  if (!recipe.valid) throw Error(JSON.stringify(recipe.diagnostics));
  const expected = replayGenerationRecipe(recipe.data);
  if (!expected.valid) throw Error(JSON.stringify(expected.diagnostics));
  const dir = await mkdtemp(join(tmpdir(), "oneroster-recipe-"));
  const path = join(dir, "recipe.json"), out = join(dir, "bulk.zip");
  await writeFile(path, JSON.stringify(recipe.data));
  const args = ["generate", "--recipe", path, "--out", out];
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  try {
    expect(await runCli(args)).toBe(0);
    expect(JSON.parse(log.mock.calls.at(-1)![0])).toMatchObject({
      revisionId: plan.data.revisionId, diagnostics: expected.diagnostics
    });
    const api = createOneRoster({ version: "1.2" });
    const zip = api.write(expected.data.exchange.roster, "zip");
    if (!zip.valid) throw Error(JSON.stringify(zip.diagnostics));
    const parsed = api.parse(await readFile(out));
    expect(parsed.valid).toBe(true);
    expect(parsed).toEqual(api.parse(zip.data));
    expect(await runCli([...args, "--seed", "11"])).toBe(1);
  } finally {
    log.mockRestore();
  }
});
