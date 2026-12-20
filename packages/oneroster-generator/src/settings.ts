import { generationSettings, invalidConfig, resolveConfig, type GenerationSettings } from "./config.js";
import type { OperationContext } from "./scenario.js";
import { z } from "zod";

/** Edit future generation without rewriting records or releasing any IDs. */
export interface SettingsChange {
  /** Operation discriminator. */
  kind: "settings";
  /** Omitted settings retain the previous revision's conventions. */
  settings: GenerationSettings;
}

const change = z.strictObject({ kind: z.literal("settings"), settings: generationSettings });

type Defaults = NonNullable<GenerationSettings["defaults"]>;

function mergePreferences(before: Defaults = {}, patch: Defaults = {}) {
  return {
    ...before, ...patch,
    counts: { ...before.counts, ...patch.counts },
    usernames: { ...before.usernames, ...patch.usernames },
    emails: { ...before.emails, ...patch.emails }
  };
}

export function updateSettings(context: OperationContext, operation: SettingsChange) {
  const parsed = change.safeParse(operation);
  if (!parsed.success) {
    for (const issue of invalidConfig(parsed.error).diagnostics) context.fail(issue.code, issue.message, issue.path);
    return;
  }
  const { draft } = context;
  const previous = draft.config;
  const { schools, defaults, families, ...patch } = parsed.data.settings;
  const overrides = new Map(Object.entries(schools ?? {}));
  const config = {
    ...previous, ...patch,
    // Explicit families, like school overrides, only reserve positions in the baseline.
    families: {
      mode: draft.settings.families?.mode ?? "fixed", ...previous.families, ...families, explicit: undefined,
      metadata: families?.metadata ? { ...previous.families?.metadata, ...families.metadata } : previous.families?.metadata
    },
    district: { ...previous.district, ...patch.district },
    calendar: { ...previous.calendar, ...patch.calendar },
    idFormats: { ...previous.idFormats, ...patch.idFormats },
    idPrefixes: { ...previous.idPrefixes, ...patch.idPrefixes },
    defaults: mergePreferences(previous.defaults, defaults),
    // Indexed overrides belong to the original batch. Its records already exist.
    schools: previous.schools!.map(({ overrides: _batch, ...plan }) => {
      const override = overrides.get(plan.sourcedId!);
      overrides.delete(plan.sourcedId!);
      if (!override) return plan;
      return {
        ...plan, ...mergePreferences(plan, override),
        idFormats: { ...plan.idFormats, ...override.idFormats }
      };
    })
  };
  for (const id of overrides.keys()) {
    context.fail("unknown_school", "Choose a saved school ID.", "settings.schools." + id);
  }
  const resolved = resolveConfig(config);
  if (!resolved.valid) {
    for (const issue of resolved.diagnostics) {
      const path = issue.path?.replace(/^schools\[(\d+)\]/, (_, i) => "schools." + config.schools[i]!.sourcedId);
      context.fail(issue.code, issue.message, path ? "settings." + path : "settings");
    }
    return;
  }
  if (overrides.size) return;
  draft.config = config;
  draft.settings = resolved.data;
}
