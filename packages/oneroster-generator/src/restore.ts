import type { AuthoredFileSet } from "@nicelion/oneroster";
import { compareRosters } from "./changes.js";
import { resolveConfig, type DistrictConfig, type Result } from "./config.js";
import { identitySpaces } from "./identity.js";
import { childSnapshot, observedIds, snapshotEnvelope, sealSnapshot, validateSnapshot, type Snapshot } from "./snapshot.js";

/** Provenance of a complete saved revision in a trusted linear archive. */
export interface SavedTransition {
  /** Previous revision in the archive. */
  previous: Snapshot;
  /** Effective date of the recorded change. */
  effectiveDate: string;
  /** UTC modification timestamp of the recorded change. */
  modifiedAt: string;
}

/**
 * Recover an existing bulk revision without rerunning its creation recipe.
 * Supply organization IDs in the config. Use importBaseline for external CSV.
 * Missing rows stay reserved but do not constitute proof of explicit deletion.
 */
export function restoreRevision(roster: AuthoredFileSet, config: DistrictConfig,
  transition?: SavedTransition): Result<Snapshot> {
  if (!snapshotEnvelope.shape.roster.safeParse(roster).success) {
    return { valid: false, diagnostics: [{ severity: "error", code: "invalid_snapshot",
      path: "roster", message: "Supply a complete saved bulk roster." }] };
  }
  const resolved = resolveConfig(config);
  if (!resolved.valid) return resolved;
  const validated = transition && validateSnapshot(transition.previous);
  if (validated && !validated.valid) return validated;
  const previous = validated?.data;
  const reservations = observedIds(roster);
  if (!previous || !transition) {
    return validateSnapshot(sealSnapshot({ roster, config, settings: resolved.data,
      reservations, revision: 0, parentId: null, ancestors: [] }));
  }
  if (previous.settings.district?.sourcedId !== resolved.data.district?.sourcedId) {
    return { valid: false, diagnostics: [{ severity: "error", code: "unrelated_revisions",
      message: "The saved revisions belong to different districts." }] };
  }
  for (const file of identitySpaces) {
    const issued = previous.reservations[file];
    if (issued) reservations[file] = [...new Set([...issued, ...(reservations[file] ?? [])])];
  }
  return childSnapshot(previous, { ...previous, roster, config, settings: resolved.data, reservations },
    transition, compareRosters(previous.roster, roster).changes);
}
