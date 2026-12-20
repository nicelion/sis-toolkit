import { z } from "zod";
import generator from "../package.json" with { type: "json" };
import csvBinding from "@nicelion/oneroster/package.json" with { type: "json" };
import faker from "@faker-js/faker/package.json" with { type: "json" };
import type { DataFilename } from "@nicelion/oneroster";
import type { DistrictConfig, GeneratorDiagnostic, Result } from "./config.js";
import type { ChangeCounts } from "./changes.js";
import { generateBaseline, validateSnapshot, type Snapshot } from "./snapshot.js";
import { applyScenario, scenarioEnvelope, type Preview, type Scenario } from "./scenario.js";

/** Exact packages used for record generation and validation. */
export interface SimulationVersions {
  /** Generator package. */
  readonly generator: string;
  /** CSV binding package. */
  readonly csvBinding: string;
  /** Seeded data provider. */
  readonly faker: string;
}

/** Copy these versions into new simulation documents. */
export const simulationVersions: SimulationVersions = Object.freeze({
  generator: generator.version, csvBinding: csvBinding.version, faker: faker.version
});

/** A dated operation batch with optional assertions against the resulting revision. */
export interface SimulationStep extends Scenario {
  /** Optional digest covering every record, setting and reservation. */
  expectRevisionId?: string;
  /** Assert only the supplied counts, keyed by CSV filename. */
  expect?: Partial<Record<DataFilename, Partial<ChangeCounts>>>;
}

/** Recreate a district under the pinned versions. */
export interface RecipeStart {
  /** Generate a new baseline. */
  kind: "generate";
  /** Settings including any seed or explicit overrides. */
  config: Readonly<DistrictConfig>;
}

/** Branch from existing records. */
export interface SnapshotStart {
  /** Resume saved state. */
  kind: "snapshot";
  /** Complete revision with its allocation history. */
  snapshot: Snapshot;
}

/** JSON format for a portable simulation. */
export interface Simulation {
  /** Document format. */
  schemaVersion: 1;
  /** Copy simulationVersions when creating a new recipe. */
  versions: SimulationVersions;
  /** Generate a baseline or resume an archived revision with its allocation history. */
  start: RecipeStart | SnapshotStart;
  /** Ordered dated changes. */
  steps: readonly SimulationStep[];
}

/** Results of a valid execution. Check mismatches before accepting the simulation. */
export interface SimulationRun {
  /** Initial revision. */
  start: Snapshot;
  /** Changes, selections and resulting snapshots. */
  steps: Preview[];
  /** Latest revision, or start if no changes were supplied. */
  final: Snapshot;
  /** Unmet expectations, separate from execution diagnostics. */
  mismatches: GeneratorDiagnostic[];
}

const count = z.int().nonnegative();
const counts = z.strictObject({ added: count, updated: count, removed: count, unchanged: count }).partial();
const versions = z.strictObject({ generator: z.string(), csvBinding: z.string(), faker: z.string() });
const document = z.strictObject({
  schemaVersion: z.literal(1), versions,
  start: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("generate"), config: z.object({}) }),
    z.strictObject({ kind: z.literal("snapshot"), snapshot: z.object({}) })
  ]),
  steps: z.array(scenarioEnvelope.extend({
    expectRevisionId: z.string().regex(/^[0-9a-f]{64}$/).optional(),
    expect: z.record(z.string().regex(/^[a-zA-Z]+[.]csv$/), counts).optional()
  }))
});

/** Replay a portable simulation without mutating any saved revision. */
export function runSimulation(input: unknown): Result<SimulationRun> {
  const parsed = document.safeParse(input);
  if (!parsed.success) return { valid: false, diagnostics: parsed.error.issues.map(issue => ({
    severity: "error", code: "invalid_simulation", path: issue.path.join("."),
    message: "Supply a version 1 simulation with a start and ordered dated steps."
  })) };
  const simulation = input as Simulation;
  for (const key of Object.keys(simulationVersions) as (keyof typeof simulationVersions)[]) {
    if (simulation.versions[key] !== simulationVersions[key]) return { valid: false, diagnostics: [{
      severity: "error", code: "incompatible_version", path: "versions." + key,
      message: "Replay requires matching package versions. Installed " + key + " is " + simulationVersions[key] + "."
    }] };
  }
  const { start, steps } = simulation;
  const initial = start.kind === "generate" ? generateBaseline(start.config) : validateSnapshot(start.snapshot);
  if (!initial.valid) return initial;
  const data: SimulationRun = { start: initial.data, final: initial.data, steps: [], mismatches: [] };
  const diagnostics = [...initial.diagnostics];
  for (const [index, { expect, expectRevisionId, ...scenario }] of steps.entries()) {
    const result = applyScenario(data.final, scenario);
    diagnostics.push(...result.diagnostics.map(issue => ({
      ...issue, path: "steps[" + index + "]" + (issue.path ? "." + issue.path : "")
    })));
    if (!result.valid) return { valid: false, diagnostics };
    data.steps.push(result.data);
    data.final = result.data.snapshot;
    function mismatch(path: string, message: string) {
      data.mismatches.push({ severity: "error", code: "assertion_mismatch", path: "steps[" + index + "]." + path, message });
    }
    for (const [file, expected] of Object.entries(expect ?? {})) {
      const counts = result.data.summary[file as DataFilename];
      for (const [key, value] of Object.entries(expected)) {
        const actual = counts?.[key as keyof ChangeCounts];
        if (actual !== value) mismatch("expect." + file + "." + key,
          "Expected " + value + ", received " + (actual ?? "no file") + ".");
      }
    }
    if (expectRevisionId && data.final.revisionId !== expectRevisionId)
      mismatch("expectRevisionId", "Resulting snapshot differs from the saved revision.");
  }
  return { valid: true, data, diagnostics };
}
