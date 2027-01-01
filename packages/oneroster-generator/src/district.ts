import type { AuthoredFileSet } from "@nicelion/oneroster";
import { generateDelta } from "./delta.js";
import { applyScenario, type Preview, type Scenario } from "./scenario.js";
import type { DistrictConfig, Result } from "./config.js";
import { defaultPrefixes } from "./engine.js";
import { IdAllocator, IdError } from "./identity.js";
import { canonicalJson, generateBaseline, validateSnapshot, type Snapshot } from "./snapshot.js";

/** An independent in-memory branch of one district. */
export interface District {
  /** Immutable revision suitable for JSON persistence. */
  readonly current: Snapshot;
  /** Propose a revision without advancing the session. */
  preview(scenario: Scenario): Result<Preview>;
  /** Replay a reviewed proposal and advance only on an exact match. */
  commit(preview: Preview): Result<Snapshot>;
  /** Apply a scenario immediately and return the committed revision. */
  apply(scenario: Scenario): Result<Snapshot>;
  /** Export net changes since an ancestor of this revision. */
  deltaSince(previous: Snapshot): Result<AuthoredFileSet>;
  /** Inspect the next user ID for a school without reserving it. */
  previewUserId(kind: "student" | "parent" | "teacher" | "admin", schoolId: string): Result<string>;
}

function session(start: Result<Snapshot>): Result<District> {
  if (!start.valid) return start;
  let current = start.data;
  function advance(result: Result<Preview>): Result<Snapshot> {
    if (!result.valid) return result;
    current = result.data.snapshot;
    return { valid: true, data: current, diagnostics: result.diagnostics };
  }
  const data: District = {
    deltaSince(previous) { return generateDelta(previous, current); },
    apply(scenario) { return advance(applyScenario(current, scenario)); },
    commit(preview) {
      if (preview?.sourceRevisionId !== current.revisionId) return { valid: false, diagnostics: [{
        severity: "error", code: "stale_preview", message: "Preview the scenario against the current revision."
      }] };
      const replay = applyScenario(current, preview.scenario);
      if (!replay.valid || canonicalJson(preview) !== canonicalJson(replay.data)) return { valid: false, diagnostics: [{
        severity: "error", code: "altered_preview", message: "The proposal differs from the replayed scenario."
      }] };
      return advance(replay);
    },
    preview(scenario) { return applyScenario(current, scenario); },
    get current() { return current; },
    previewUserId(kind, schoolId) {
      const settings = current.settings;
      const school = settings.schools.find(plan => plan.sourcedId === schoolId);
      if (!school) return { valid: false, diagnostics: [{
        severity: "error", code: "unknown_school", path: "schoolId", message: "Choose an existing school."
      }] };
      const ids = new IdAllocator(current.reservations);
      const prefix = settings.idPrefixes?.[kind] ?? defaultPrefixes[kind];
      try {
        const id = ids.allocate(kind, prefix + "-1", {
          seed: settings.seed, year: settings.calendar.year, idFormats: school.idFormats,
          districtAbbreviation: settings.district?.abbreviation, schoolAbbreviation: school.abbreviation
        });
        return { valid: true, data: id, diagnostics: [] };
      } catch (error) {
        if (error instanceof IdError) return { valid: false, diagnostics: [error.diagnostic] };
        throw error;
      }
    }
  };
  return { valid: true, data, diagnostics: start.diagnostics };
}

/** Start a new session from generated records. */
export function createDistrict(config: DistrictConfig = {}): Result<District> {
  return session(generateBaseline(config));
}

/** Resume saved records or branch from a snapshot without regenerating the district. */
export function openDistrict(input: unknown): Result<District> {
  return session(validateSnapshot(input));
}
