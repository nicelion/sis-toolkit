import { it, expect } from "vitest";
import { createOneRoster } from "@nicelion/oneroster";
import { runSimulation, simulationVersions, type Result, type Simulation } from "../src/index.js";

function unwrap<T>(result: Result<T>): T {
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  return result.data;
}

const step = {
  effectiveDate: "2025-10-02", modifiedAt: "2025-10-02T12:00:00.000Z",
  operations: [{ kind: "access", users: { role: "student", count: 2, seed: 7 }, enabledUser: "false" }],
  expect: { "users.csv": { updated: 2 } }
} as const;
const recipe = {
  schemaVersion: 1, versions: simulationVersions,
  start: { kind: "generate", config: { seed: 42, schoolCount: 2 } }, steps: [step]
} satisfies Simulation;

it("replays a seeded recipe from the serialized baseline with the same selections, records and counts", () => {
  const generated = unwrap(runSimulation(recipe));
  expect(generated.mismatches).toEqual([]);
  const [preview] = generated.steps;
  expect(preview!.summary["users.csv"]?.updated).toBe(2);
  const saved = JSON.parse(JSON.stringify({ ...recipe, start: { kind: "snapshot", snapshot: generated.start },
    steps: [{ ...step, operations: preview!.resolvedOperations }] }));
  const replay = unwrap(runSimulation(saved));
  expect(replay.final).toEqual(generated.final);
  expect(replay.steps[0]!.resolvedOperations).toEqual(preview!.resolvedOperations);
  const csv = createOneRoster({ version: "1.2" });
  const parsed = unwrap(csv.parse(unwrap(csv.write(replay.final.roster, "zip"))));
  expect(parsed.files["users.csv"]!.rows.filter(row => !row.enabledUser)).toHaveLength(2);
});

it("rejects incompatible versions and malformed later steps before generating a baseline", () => {
  const invalid = { ...recipe, start: { kind: "generate", config: { seed: -1 } } };
  for (const key of Object.keys(simulationVersions)) {
    expect(runSimulation({ ...invalid, versions: { ...simulationVersions, [key]: "0.0.0" } }))
      .toMatchObject({ valid: false, diagnostics: [{ code: "incompatible_version", path: "versions." + key }] });
  }
  for (const input of [{ ...invalid, schemaVersion: 2 }, { ...invalid, steps: [step, { ...step, effectiveDate: "bad" }] },
    { ...invalid, steps: [{ ...step, expect: { "users.csv": { update: 1 } } }] }, null]) {
    expect(runSimulation(input)).toMatchObject({ valid: false, diagnostics: [{ code: "invalid_simulation" }] });
  }
});

it("reports mismatches separately from invalid group selections", () => {
  const wrong = { ...step, expect: { "users.csv": { updated: 3 } }, expectRevisionId: "0".repeat(64) };
  const replay = unwrap(runSimulation({ ...recipe, steps: [wrong] }));
  expect(replay.mismatches).toMatchObject([
    { code: "assertion_mismatch", path: "steps[0].expect.users.csv.updated" },
    { code: "assertion_mismatch", path: "steps[0].expectRevisionId" }
  ]);
  const access = step.operations[0];
  const changed = { ...access, users: { ...access.users, resolvedIds: ["wrong"] } };
  expect(runSimulation({ ...recipe, steps: [{ ...step, operations: [changed] }] }))
    .toMatchObject({ valid: false, diagnostics: [{ code: "selection_mismatch", path: "steps[0].operations[0].users.resolvedIds" }] });
});
