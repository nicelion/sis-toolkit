import { z } from "zod";
import sced from "@nicelion/sced-utils/package.json" with { type: "json" };
import { district, invalidConfig, type DistrictConfig, type Result } from "./config.js";
import { generateExchange, profileSchema, type Exchange, type ExchangeProfile } from "./exchange.js";
import { checkReview, previewGeneration, type GenerationPlan } from "./plan.js";
import { simulationVersions, type SimulationVersions } from "./simulation.js";
import { materializePlan, type Snapshot } from "./snapshot.js";

const versions = Object.freeze({ ...simulationVersions, sced: sced.version, templates: 1 });

/** Portable instructions for reproducing one reviewed district. */
export interface GenerationRecipe {
  /** Recipe document format. */
  schemaVersion: 1;
  /** Package versions and school template catalog revision. */
  versions: SimulationVersions & {
    /** SCED course lookup package. */
    readonly sced: string;
    /** Revision of the built-in school presets. */
    readonly templates: number;
  };
  /** Expected generation plan digest. */
  revisionId: string;
  /** Expanded template settings including seeds, identities, overrides and locks. */
  config: Readonly<DistrictConfig>;
  /** Receiver representation, independent of delivery. */
  profile: ExchangeProfile;
}

/** Capture reviewed inputs without serializing a snapshot or connection settings. */
export function createGenerationRecipe(plan: GenerationPlan, profile: ExchangeProfile = {}): Result<GenerationRecipe> {
  const review = checkReview(plan);
  if (!review.valid) return review;
  const parsed = profileSchema.safeParse(profile);
  if (!parsed.success) return invalidConfig(parsed.error);
  return { valid: true, diagnostics: plan.diagnostics, data: {
    schemaVersion: 1, versions, revisionId: plan.revisionId, config: plan.config, profile: parsed.data
  } };
}

/** Recreate the plan, baseline and bulk exchange from a JSON document. */
export function replayGenerationRecipe(input: unknown): Result<{
  /** Recomputed decisions. */
  plan: GenerationPlan;
  /** Complete baseline. */
  snapshot: Snapshot;
  /** Bulk records ready to package. */
  exchange: Exchange;
}> {
  const parsed = z.strictObject({
    schemaVersion: z.number(), versions: z.strictObject({
      generator: z.string(), csvBinding: z.string(), faker: z.string(), sced: z.string(), templates: z.number()
    }),
    revisionId: z.string(), config: district, profile: profileSchema
  }).safeParse(input);
  if (!parsed.success) return invalidConfig(parsed.error);
  const { schemaVersion, versions: pins } = parsed.data;
  function incompatible(path: string, expected: string | number): Result<never> {
    return { valid: false, diagnostics: [{
      severity: "error", path, code: "incompatible_version",
      message: `This generator requires ${path} ${expected}. Replay with the versions recorded in the recipe.`
    }] };
  }
  if (schemaVersion !== 1) return incompatible("schemaVersion", 1);
  for (const key of Object.keys(versions) as (keyof typeof versions)[]) {
    if (pins[key] !== versions[key]) return incompatible(`versions.${key}`, versions[key]);
  }
  const plan = previewGeneration(parsed.data.config);
  if (!plan.valid) return plan;
  if (plan.data.revisionId !== parsed.data.revisionId) return { valid: false, diagnostics: [{
    severity: "error", path: "revisionId", code: "revision_mismatch",
    message: "The plan differs from the reviewed revision. Review the settings again before exporting."
  }] };
  const snapshot = materializePlan(plan.data);
  if (!snapshot.valid) return snapshot;
  const exchange = generateExchange(snapshot.data, parsed.data.profile);
  if (!exchange.valid) return exchange;
  return { valid: true, diagnostics: [...snapshot.diagnostics, ...exchange.diagnostics],
    data: { plan: plan.data, snapshot: snapshot.data, exchange: exchange.data } };
}
