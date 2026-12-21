import { expect, it } from "vitest";
import {
  createGenerationRecipe, replayGenerationRecipe, materializePlan,
  previewGeneration, rerollPlan, type Result
} from "../src/index.js";

function unwrap<T>(result: Result<T>) {
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  return result.data;
}

function review() {
  const plan = unwrap(previewGeneration({
    seed: 123, schools: [{ settingsId: 8, grades: ["07"], counts: { students: 10, teachers: 2 },
      overrides: { students: [{ index: 1, givenName: "Ada" }] },
      courses: [{ title: "Math", sections: 2 }] }]
  }));
  return unwrap(rerollPlan(plan, { placements: 66, lockStudents: [{ schoolSettingsId: 8, index: 1 }] }));
}

it("reproduces reviewed placements, identities and records with an independent exchange profile", () => {
  const plan = review();
  const recipe = unwrap(createGenerationRecipe(plan, { periods: false }));
  const replay = unwrap(replayGenerationRecipe(JSON.parse(JSON.stringify(recipe))));
  expect(replay.plan).toEqual(plan);
  expect(replay.snapshot).toEqual(unwrap(materializePlan(plan)));
  expect(replay.exchange.roster.files["classes.csv"]!.rows[0]!.periods).toBeUndefined();
});

it("names incompatible versions and refuses drift, dangling locks and delivery credentials", () => {
  const recipe = unwrap(createGenerationRecipe(review()));
  expect(replayGenerationRecipe({ ...recipe, versions: { ...recipe.versions, templates: 2 } })).toMatchObject({
    valid: false, diagnostics: [{ code: "incompatible_version", path: "versions.templates" }]
  });
  expect(replayGenerationRecipe({ ...recipe, config: { ...recipe.config, seed: 77 } })).toMatchObject({
    valid: false, diagnostics: [{ code: "revision_mismatch" }]
  });
  const edited = structuredClone(recipe);
  edited.config.schools![0]!.placementLocks![0]!.enrollments[0]!.courseSettingsId = 900;
  expect(replayGenerationRecipe(edited)).toMatchObject({
    valid: false, diagnostics: [expect.objectContaining({ path: expect.stringContaining("placementLocks") })]
  });
  expect(createGenerationRecipe(review(), { periods: false, ...{ password: "secret" } }).valid).toBe(false);
});
