import { freeze, canonicalJson } from "./canonical.js";
export { canonicalJson } from "./canonical.js";
import { matchesFamilyMetadata } from "./family-exchange.js";
import { family, validMembership, type Family } from "./families.js";
import { planCourses } from "./courses.js";
import type { RecordChange } from "./changes.js";
import type { DeletionFact } from "./deletion.js";
import { createOneRoster, type AuthoredFileSet, type DataFilename } from "@nicelion/oneroster";
import { z } from "zod";
import { sha256 } from "@noble/hashes/sha2";
import { bytesToHex } from "@noble/hashes/utils";
import { resolveConfig, type DistrictConfig, type ResolvedDistrictConfig, type Result } from "./config.js";
import { checkReview, previewGeneration, type GenerationPlan } from "./plan.js";
import type { BaselineObserver } from "./engine.js";
import { emitRosters } from "./generate.js";
import { identitySpaces, type IdReservations } from "./identity.js";

/** A deeply frozen, JSON-serializable revision of one district. */
export interface Snapshot {
  /** Known primary families. Absent when family boundaries are unknown. */
  readonly families?: Family[];
  /** All bulk records, suitable for the CSV writer. */
  readonly roster: AuthoredFileSet;
  /** Explicit overrides with organization IDs bound to the saved rows. */
  readonly config: Readonly<DistrictConfig>;
  /** Effective generation settings at this revision. */
  readonly settings: ResolvedDistrictConfig;
  /** IDs issued along this branch, including retired records. */
  readonly reservations: IdReservations;
  /** IDs retired before import are unknown on this branch. */
  readonly incompleteIdHistory?: true;
  /** Zero for a baseline, increasing along one branch. */
  readonly revision: number;
  /** SHA-256 of the canonical JSON state including ancestry. */
  readonly revisionId: string;
  /** Immediate predecessor, or null at the baseline. */
  readonly parentId: string | null;
  /** Preceding revision IDs from baseline to parent. */
  readonly ancestors: string[];
  /** Date of the most recent scenario, absent at generation. */
  readonly effectiveDate?: string;
  /** UTC modification time of the most recent scenario. */
  readonly modifiedAt?: string;
  /** Explicit removals in this revision and all preceding revisions. */
  readonly deletions?: DeletionFact[];
  /** Last changed UTC timestamp by file and sourced ID. */
  readonly modifications?: Partial<Record<DataFilename, Record<string, string>>>;
}

export function observedIds(roster: AuthoredFileSet): IdReservations {
  const ids: IdReservations = {};
  for (const file of identitySpaces) {
    const part = roster.files[file];
    if (part) ids[file] = part.rows.map(row => row.sourcedId);
  }
  return ids;
}

// Older snapshots include the former course defaults in their hashed settings.
// Reconstruct those settings only for validation. Never rewrite the saved records.
function legacyCourseSettings(plan: ResolvedDistrictConfig, config: DistrictConfig, catalog: "local" | "sced") {
  const titles = ["English Language Arts", "Mathematics", "Science", "Social Studies",
    "Computer Science", "Visual Arts", "Physical Education", "World Languages"];
  return {
    ...plan,
    schools: plan.schools.map((school, index) => {
      const list = config.schools?.[index]?.courses ?? config.defaults?.courses;
      if (catalog === "sced") {
        const classes = config.schools?.[index]?.counts?.classes ?? plan.defaults.counts.classes;
        const courses = planCourses({ ...school.counts, classes }, list, school.terms, plan.seed, index, undefined);
        return { ...school, courses };
      }
      const courses = school.courses.map(({ terms, sections }, i) => {
        const input = list?.[i];
        const title = input?.title?.trim() ? input.title : (!list && titles[i]) || "Course " + (i + 1);
        return { title, subjects: input?.subjects ?? [title], terms, sections };
      });
      return { ...school, courses };
    })
  };
}

export function sealSnapshot(input: Omit<Snapshot, "revisionId">): Snapshot {
  // A spread from a previous snapshot may still include its ID.
  const hash = sha256.create();
  // Copy and hash the same canonical JSON in bounded pieces. A single string
  // holding every file can exceed V8's maximum length even with heap to spare.
  function copy(value: unknown): unknown {
    if (Array.isArray(value)) {
      const items: unknown[] = [];
      hash.update("[");
      for (let i = 0; i < value.length; i += 1024) {
        if (i) hash.update(",");
        const chunk = canonicalJson(value.slice(i, i + 1024));
        hash.update(chunk.slice(1, -1));
        for (const item of JSON.parse(chunk)) items.push(item);
      }
      hash.update("]");
      return items;
    }
    if (!value || typeof value !== "object") {
      const json = canonicalJson(value);
      hash.update(json);
      return JSON.parse(json);
    }
    hash.update("{");
    // Object enumeration puts integer keys first, just like canonicalJson.
    const sorted = Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
    const object = Object.fromEntries(Object.entries(sorted).map(([key, v], index) => {
      hash.update((index ? "," : "") + JSON.stringify(key) + ":");
      return [key, copy(v)];
    }));
    hash.update("}");
    return object;
  }
  const state = copy({ ...input, revisionId: undefined }) as Omit<Snapshot, "revisionId">;
  return freeze({ ...state, revisionId: bytesToHex(hash.digest()) });
}

export function childSnapshot(previous: Snapshot, draft: Snapshot,
  { effectiveDate, modifiedAt }: { effectiveDate: string; modifiedAt: string },
  changes: readonly RecordChange[]): Result<Snapshot> {
  const modifications = structuredClone(previous.modifications ?? {});
  for (const { file, sourcedId } of changes) {
    const times = modifications[file] ??= {};
    Object.defineProperty(times, sourcedId, { value: modifiedAt, enumerable: true, configurable: true });
  }
  return validateSnapshot(sealSnapshot({
    ...draft, effectiveDate, modifiedAt, modifications, revision: previous.revision + 1,
    parentId: previous.revisionId, ancestors: [...previous.ancestors, previous.revisionId]
  }));
}

/** Generate and retain one complete district, ready for storage or independent sessions. */
export function generateBaseline(input: DistrictConfig = {}): Result<Snapshot> {
  const plan = previewGeneration(input);
  return plan.valid ? materializePlan(plan.data) : plan;
}

/** Create the complete baseline from a reviewed district plan. */
export function materializePlan(plan: GenerationPlan, current?: DistrictConfig): Result<Snapshot> {
  const review = checkReview(plan, current);
  if (!review.valid) return review;
  return buildBaseline(plan);
}

export function buildBaseline(plan: GenerationPlan, observer?: BaselineObserver): Result<Snapshot> {
  const generated = emitRosters([plan.settings], [plan.schedules], plan.settings, plan.diagnostics, false,
    undefined, undefined, undefined, observer);
  if (!generated.valid) return generated;
  const { roster, families } = generated.data;
  const { schools, ...options } = plan.config;
  const orgs = roster.files["orgs.csv"]!.rows;
  const config = {
    ...options,
    district: { ...options.district, sourcedId: orgs[0]!.sourcedId },
    schools: orgs.slice(1).map((org, index) => ({ ...schools?.[index], sourcedId: org.sourcedId }))
  };
  const settings = {
    ...plan.settings, district: config.district,
    schools: plan.settings.schools.map((school, index) => ({ ...school, sourcedId: config.schools[index]!.sourcedId }))
  };
  const data = sealSnapshot({
    families, roster, config, settings, reservations: observedIds(roster),
    revision: 0, parentId: null, ancestors: []
  });
  return { valid: true, data, diagnostics: generated.diagnostics };
}

const digest = z.string().regex(/^[0-9a-f]{64}$/);
export const idReservations = z.partialRecord(z.enum(identitySpaces), z.array(z.string().min(1)));
export const snapshotEnvelope = z.strictObject({
  families: z.array(family).optional(),
  incompleteIdHistory: z.literal(true).optional(),
  revisionId: digest, revision: z.int().nonnegative(), parentId: digest.nullable(),
  ancestors: z.array(digest),
  effectiveDate: z.iso.date().optional(),
  modifiedAt: z.iso.datetime({ precision: 3 }).optional(),
  deletions: z.array(z.strictObject({
    file: z.enum(identitySpaces), sourcedId: z.string().min(1), row: z.object({ sourcedId: z.string() }),
    modifiedAt: z.iso.datetime({ precision: 3 }), sourceRevisionId: digest
  })).optional(),
  modifications: z.record(z.string(), z.record(z.string(), z.iso.datetime({ precision: 3 }))).optional(),
  reservations: idReservations,
  roster: z.object({ files: z.record(z.string(), z.object({ mode: z.literal("bulk"), rows: z.array(z.object({})) })) }),
  settings: z.object({}), config: z.object({})
});

function invalid(path: string): Result<never> {
  return { valid: false, diagnostics: [{
    severity: "error", code: "invalid_snapshot", path, message: "Missing or inconsistent district snapshot data."
  }] };
}

export function validateSnapshot(input: unknown): Result<Snapshot> {
  // Work only on the detached JSON representation. Never rerun roster generation.
  let saved: Snapshot;
  try {
    saved = JSON.parse(JSON.stringify(input));
  } catch {
    return invalid("$");
  }
  const parsed = snapshotEnvelope.safeParse(saved);
  if (!parsed.success) return invalid(String(parsed.error.issues[0]?.path[0] ?? "$"));
  if (saved.families && !validMembership(saved.families)) return invalid("families");
  const { ancestors, revision, revisionId, parentId, roster, config, settings, reservations } = saved;
  if (ancestors.length !== revision || new Set(ancestors).size !== revision || ancestors.includes(revisionId)) {
    return invalid("ancestors");
  }
  if ((ancestors.at(-1) ?? null) !== parentId) return invalid("parentId");

  const orgs = roster.files["orgs.csv"]?.rows;
  if (!orgs || orgs.filter(org => org.type === "district").length !== 1) return invalid("roster");
  const validated = createOneRoster({ version: "1.2" }).validate(roster);
  if (!validated.valid) return { valid: false, diagnostics: validated.diagnostics };
  if (!matchesFamilyMetadata(roster, saved.families ?? [], settings.families?.metadata)) return invalid("families");
  const resolved = resolveConfig(config);
  if (!resolved.valid) return invalid("config");
  // Family settings were not part of the original revision hash.
  if (!settings.families && !config.families && !saved.families) delete resolved.data.families;
  // Before presets only the grouping defaults were materialized in realistic settings.
  if (settings.families?.mode === "realistic" && !settings.families.preset && resolved.data.families) {
    for (const key of ["preset", "maxChildren", "maxAdults", "compositionWeights",
      "overlappingAdults", "staffParents", "studentsWithoutContacts"] as const) {
      if (config.families?.[key] === undefined) delete resolved.data.families[key];
    }
  }
  const stored = canonicalJson(settings);
  if (canonicalJson(resolved.data) !== stored &&
    canonicalJson(legacyCourseSettings(resolved.data, config, "sced")) !== stored &&
    canonicalJson(legacyCourseSettings(resolved.data, config, "local")) !== stored) return invalid("settings");
  const schools = new Set(orgs.filter(org => org.type === "school").map(org => org.sourcedId));
  if (orgs.find(org => org.type === "district")?.sourcedId !== settings.district?.sourcedId ||
    settings.schools.length !== schools.size ||
    settings.schools.some(plan => !plan.sourcedId || !schools.has(plan.sourcedId))) return invalid("settings");

  const live = observedIds(roster);
  const lineage = new Set(ancestors);
  for (const file of identitySpaces) {
    const history = reservations[file] ?? [];
    const ids = new Set(history);
    const active = new Set(live[file]);
    const retired = new Set<string>();
    for (const fact of saved.deletions ?? []) {
      if (fact.file !== file) continue;
      const { sourcedId } = fact;
      if (!lineage.has(fact.sourceRevisionId) || fact.row.sourcedId !== sourcedId ||
          !ids.has(sourcedId) || active.has(sourcedId) || retired.has(sourcedId) ||
          !saved.modifiedAt || fact.modifiedAt > saved.modifiedAt) return invalid("deletions");
      retired.add(sourcedId);
    }
    if (history.length !== ids.size || live[file]?.some(id => !ids.has(id))) return invalid("reservations." + file);
  }
  const snapshot = sealSnapshot(saved);
  if (snapshot.revisionId !== revisionId) return invalid("revisionId");
  return { valid: true, data: snapshot, diagnostics: validated.diagnostics };
}
