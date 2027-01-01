import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { simulationVersions } from "@nicelion/oneroster-generator";
import { expect, it, vi } from "vitest";
import { runCli } from "../src/cli.js";

it("returns a machine-readable validation error or unmet assertion for CI", async () => {
  const path = join(await mkdtemp(join(tmpdir(), "oneroster-simulation-")), "simulation.json");
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  try {
    async function replay(text: string) {
      await writeFile(path, text);
      expect(await runCli(["replay", path])).toBe(1);
      return JSON.parse(log.mock.calls.at(-1)![0]);
    }
    expect(await replay("{")).toMatchObject({ valid: false, diagnostics: [{ code: "invalid_json" }] });
    const recipe = { schemaVersion: 1, versions: simulationVersions,
      start: { kind: "generate", config: { seed: 42 } }, steps: [{
        effectiveDate: "2025-10-02", modifiedAt: "2025-10-02T12:00:00.000Z",
        operations: [{ kind: "access", userId: "student-1", enabledUser: "false" }],
        expect: { "users.csv": { updated: 2 } }
      }] };
    expect(await replay(JSON.stringify(recipe))).toMatchObject({ valid: true, passed: false,
      mismatches: [{ code: "assertion_mismatch", path: "steps[0].expect.users.csv.updated" }] });
    expect(await replay(JSON.stringify({ ...recipe, schemaVersion: 2 }))).toMatchObject({
      valid: false, diagnostics: [{ code: "invalid_simulation" }]
    });
  } finally {
    log.mockRestore();
  }
});
