import { importFamilies } from "./family-exchange.js";
import { createOneRoster, type AuthoredFileSet, type ParsedFileSet } from "@nicelion/oneroster";
import { generationSettings, invalidConfig, resolveConfig, type GenerationSettings, type Result } from "./config.js";
import { identitySpaces, type IdReservations } from "./identity.js";
import { idReservations, observedIds, sealSnapshot, type Snapshot } from "./snapshot.js";

function failure(code: string, path: string, message: string): Result<never> {
  return { valid: false, diagnostics: [{ severity: "error", code, path, message }] };
}

/** Start a district from complete bulk records and explicit conventions for future generation. */
export function importBaseline(
  input: AuthoredFileSet | ParsedFileSet, settings: GenerationSettings, history?: IdReservations
): Result<Snapshot> {
  const parsed = generationSettings.safeParse(settings);
  if (!parsed.success) return invalidConfig(parsed.error);
  const roster: AuthoredFileSet = { files: input.files };
  if (input.manifest) roster.manifest = {
    "source.systemName": input.manifest["source.systemName"],
    "source.systemCode": input.manifest["source.systemCode"]
  };
  for (const [name, file] of Object.entries(roster.files)) {
    if (file.mode !== "bulk") return failure("bulk_required", "files." + name, "Supply only bulk files.");
  }
  const checked = createOneRoster({ version: "1.2" }).validate(roster);
  if (!checked.valid) return { valid: false, diagnostics: checked.diagnostics };

  const orgs = roster.files["orgs.csv"]?.rows ?? [];
  const districts = orgs.filter(org => org.type === "district");
  const district = districts[0];
  const schools = orgs.filter(org => org.type === "school");
  if (!district || districts.length !== 1 || !schools.length) {
    return failure("district_scope", "files.orgs.csv", "Supply one district and its schools.");
  }
  const parents = new Map(orgs.map(org => [org.sourcedId, org.parentSourcedId]));
  for (const school of schools) {
    let parent = school.parentSourcedId;
    const visited = new Set<string>();
    while (parent && parent !== district.sourcedId && !visited.has(parent)) {
      visited.add(parent);
      parent = parents.get(parent);
    }
    if (parent !== district.sourcedId) {
      return failure("district_scope", "files.orgs.csv", "Every school must belong to the district.");
    }
  }
  const { schools: overrides, families: preferences, ...options } = parsed.data;
  const schoolIds = new Set(schools.map(school => school.sourcedId));
  for (const id of Object.keys(overrides ?? {})) {
    if (!schoolIds.has(id)) return failure("unknown_school", "settings.schools." + id, "Choose an imported school ID.");
  }
  const config = {
    ...options,
    families: preferences && { mode: "realistic" as const, ...preferences },
    district: { ...options.district, sourcedId: district.sourcedId, name: district.name },
    schools: schools.map(({ sourcedId, name }) => ({ ...overrides?.[sourcedId], sourcedId, name }))
  };
  const resolved = resolveConfig(config);
  if (!resolved.valid) return resolved;
  const reservations = observedIds(roster);
  const diagnostics = [...checked.diagnostics, ...resolved.diagnostics];
  if (history === undefined) {
    diagnostics.push({
      severity: "warning", code: "incomplete_id_history", message: "Only live IDs are known at import."
    });
  } else {
    const prior = idReservations.safeParse(history);
    if (!prior.success) return failure("invalid_history", "history", "Supply historical IDs by filename.");
    for (const file of identitySpaces) {
      const ids = prior.data[file];
      if (ids) reservations[file] = [...new Set([...(reservations[file] ?? []), ...ids])];
    }
  }
  const families = importFamilies(roster, preferences?.relationshipRoles);
  if (!families) return failure("invalid_family_metadata", "files.users.csv", "Supply valid family memberships and labels for linked adults.");
  const data = sealSnapshot({
    families: families.length ? families : undefined,
    roster, config, settings: resolved.data, reservations, incompleteIdHistory: history === undefined ? true : undefined,
    revision: 0, parentId: null, ancestors: []
  });
  return { valid: true, data, diagnostics };
}
