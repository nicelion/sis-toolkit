import { familyReport } from "./family-report.js";
import { writeFamilyMetadata } from "./family-exchange.js";
import type { Family } from "./families.js";
import { AddressRegistry, addressRole } from "./addresses.js";
import { IdAllocator, IdError } from "./identity.js";
import { createOneRoster, type AuthoredFileSet, type Mode } from "@nicelion/oneroster";
import { z } from "zod";
import { invalidConfig, resolveDistrict, type GeneratorDiagnostic, type DistrictConfig, type Result, type ResolvedDistrictConfig } from "./config.js";
import type { SchoolSchedule } from "./timetable.js";
import { buildRoster, type BaselineObserver, type UserAddress, type GeneratedDataFile } from "./engine.js";

/** A single district recipe or ordered recipes sharing an exchange. */
export type FileSetConfig = DistrictConfig | {
  /** Districts in generation order. */
  districts: DistrictConfig[];
};
/** Optional output controls independent of generation settings. */
export interface GenerationOptions {
  /** Defaults to bulk. Delta here marks every generated row active. */
  mode?: Mode;
  /** Select files after generating records. */
  files?: GeneratedDataFile[];
}

const output = z.strictObject({
  mode: z.enum(["bulk", "delta"]).optional(),
  files: z.array(z.string().regex(/^(academicSessions|orgs|users|roles|courses|classes|enrollments)(\.csv)?$/)).optional()
});
const multiple = z.strictObject({ districts: z.array(z.unknown()).min(1) });

export function userAddress(plan: ResolvedDistrictConfig, path: string,
  addresses: { email: AddressRegistry; username: AddressRegistry; diagnostics: GeneratorDiagnostic[] }): UserAddress {
  return (index, role, firstName, lastName, sourcedId, override) => {
    const school = plan.schools[index]!;
    const key = addressRole(role) as keyof typeof school.emails;
    const input = { role, firstName, lastName, sourcedId, collisionPolicy: school.collisionPolicy,
      domain: school.domain, schoolAbbreviation: school.abbreviation, districtAbbreviation: plan.district?.abbreviation };
    const allocate = (kind: "email" | "username", template: string) => {
      const result = addresses[kind].allocate({ ...input, template, override: override?.[kind] });
      if (result.valid) return result.data;
      addresses.diagnostics.push(...result.diagnostics.map(d => ({ ...d, path: path + `schools[${index}].${kind}s.${key}` })));
      return "";
    };
    return {
      username: allocate("username", school.usernames[key] ?? "{firstName}.{lastName}.{sourcedId}"),
      email: allocate("email", school.emails[key] ?? "{firstName}.{lastName}.{sourcedId}@{domain}")
    };
  };
}

/** Generate and validate one or more synthetic districts as a single exchange. */
export function generateFileSet(input: FileSetConfig = {}, options: GenerationOptions = {}): Result<AuthoredFileSet> {
  const result = generateRoster(input, options);
  return result.valid ? { ...result, data: result.data.roster } : result;
}

/** Report each district before selecting files, in input order, from the same generation pass. */
export function generateFileSetWithFamilyReports(input: FileSetConfig = {}, options: GenerationOptions = {}): Result<{
  /** Generated file set after output selection. */
  roster: AuthoredFileSet;
  /** One report per district before output selection. */
  reports: ReturnType<typeof familyReport>[];
}> {
  const reports: ReturnType<typeof familyReport>[] = [];
  const result = generateRoster(input, options, reports);
  return result.valid ? { ...result, data: { roster: result.data.roster, reports } } : result;
}

export function generateRoster(input: FileSetConfig, options?: GenerationOptions, reports?: ReturnType<typeof familyReport>[]): Result<{ roster: AuthoredFileSet; families: Family[] }> {
  const selection = output.safeParse(options === undefined ? {} : options);
  if (!selection.success) return invalidConfig(selection.error);
  const selected = options?.files?.map(file => file.endsWith(".csv") ? file : file + ".csv");
  const multi = input && typeof input === "object" && "districts" in input;
  const parsed = multiple.safeParse(multi ? input : { districts: [input] });
  if (!parsed.success) return invalidConfig(parsed.error);
  const publisher: Pick<DistrictConfig, "systemCode" | "systemName"> = {};
  const warnings: GeneratorDiagnostic[] = [];
  const plans: ResolvedDistrictConfig[] = [];
  const memberships: SchoolSchedule[][] = [];
  for (const [index, config] of parsed.data.districts.entries()) {
    const schedules: SchoolSchedule[] = [];
    const result = resolveDistrict(config, schedules);
    memberships.push(schedules);
    if (multi) for (const d of result.diagnostics) d.path = `districts[${index}].${d.path}`;
    if (!result.valid) return result;
    warnings.push(...result.diagnostics);
    for (const key of ["systemName", "systemCode"] as const) {
      const value = result.data[key];
      if (value === undefined) continue;
      if (publisher[key] !== undefined && value !== publisher[key]) {
        return { valid: false, diagnostics: [{
          severity: "error", code: "conflicting_input", path: `districts[${index}].${key}`,
          message: "All districts must agree on the exchange publisher."
        }] };
      }
      publisher[key] = value;
    }
    plans.push(result.data);
  }
  return emitRosters(plans, memberships, publisher, warnings, multi, options, selected, reports);
}

export function emitRosters(plans: ResolvedDistrictConfig[], memberships: SchoolSchedule[][],
  publisher: Pick<DistrictConfig, "systemName" | "systemCode">, warnings: GeneratorDiagnostic[],
  multi: boolean, options?: GenerationOptions, selected?: string[], reports?: ReturnType<typeof familyReport>[], observer?: BaselineObserver
): Result<{ roster: AuthoredFileSet; families: Family[] }> {
  const families: Family[] = [];
  const roster: AuthoredFileSet = {
    manifest: { "source.systemName": publisher.systemName, "source.systemCode": publisher.systemCode },
    files: {}
  };
  const addresses = {
    email: new AddressRegistry("email"), username: new AddressRegistry("username"), diagnostics: [] as GeneratorDiagnostic[]
  };
  const ids = new IdAllocator();
  const location = (index: number) => multi ? `districts[${index}].` : "";
  try {
    for (const [index, plan] of plans.entries()) {
      if (plan.district?.sourcedId) ids.reserve("district", plan.district.sourcedId, location(index) + "district.sourcedId");
      plan.families?.explicit?.forEach((family, i) => family.adults.forEach((adult, j) => {
        if ("sourcedId" in adult) ids.reserve("parent", adult.sourcedId, location(index) + `families.explicit[${i}].adults[${j}].sourcedId`);
      }));
      plan.schools.forEach((school, i) => {
        for (const [group, overrides] of Object.entries(school.overrides ?? {})) {
          overrides?.forEach(({ sourcedId, email, username }, j) => {
            if (email) addresses.email.reserveOverride(email);
            if (username) addresses.username.reserveOverride(username);
            if (sourcedId) ids.reserve("student", sourcedId, location(index) + `schools[${i}].overrides.${group}[${j}].sourcedId`);
          });
        }
        if (school.sourcedId) ids.reserve("school", school.sourcedId, location(index) + `schools[${i}].sourcedId`);
      });
    }
    for (const [index, plan] of plans.entries()) {
      const firstFamily = families.length;
      const district = buildRoster(plan, memberships[index]!, options ?? {}, ids, location(index), userAddress(plan, location(index), addresses), families,
        observer && { ...observer, ready(files) {
          writeFamilyMetadata({ files }, families, plan.families?.metadata);
          observer.ready(files);
        } });
      const members = families.slice(firstFamily);
      reports?.push(familyReport({ roster: district, families: members, settings: plan }));
      if (!observer) writeFamilyMetadata(district, members, plan.families?.metadata);
      if (addresses.diagnostics.length) return { valid: false, diagnostics: addresses.diagnostics };
      if (options && plan.schools.some(s => s.courses.some(c => c.includeInExport === false))) {
        const validation = createOneRoster({ version: "1.2" }).validate(district);
        if (!validation.valid) return { valid: false, diagnostics: validation.diagnostics };
        selectOfferings(district, plan);
      }
      for (const [file, part] of Object.entries(district.files)) {
        if (selected && !selected.includes(file)) continue;
        const key = file as keyof typeof roster.files;
        const existing = roster.files[key];
        Object.assign(roster.files, {
          [key]: existing ? { ...part, rows: [...existing.rows, ...part.rows] } : part
        });
      }
    }
  } catch (error) {
    if (error instanceof IdError) return { valid: false, diagnostics: [error.diagnostic] };
    throw error;
  }
  observer?.validate();
  const { valid, diagnostics } = createOneRoster({ version: "1.2" }).validate(roster);
  return valid ? { valid, data: { roster, families }, diagnostics: [...warnings, ...diagnostics] } : { valid, diagnostics };
}

// The baseline retains all offerings. Apply the selection only to file sets,
// after allocating IDs and validating the full district.
function selectOfferings({ files }: AuthoredFileSet, plan: ResolvedDistrictConfig) {
  const offerings = plan.schools.flatMap(s => s.courses);
  const courses = files["courses.csv"];
  const classes = files["classes.csv"];
  const enrollments = files["enrollments.csv"];
  if (!courses) return;
  const excluded = new Set(courses.rows.filter((_, i) => offerings[i]!.includeInExport === false).map(c => c.sourcedId));
  courses.rows = courses.rows.filter(c => !excluded.has(c.sourcedId));
  if (!courses.rows.length) delete files["courses.csv"];
  if (!classes) return;
  classes.rows = classes.rows.filter(c => !excluded.has(c.courseSourcedId));
  if (!classes.rows.length) delete files["classes.csv"];
  if (!enrollments) return;
  const retained = new Set(classes.rows.map(c => c.sourcedId));
  enrollments.rows = enrollments.rows.filter(e => retained.has(e.classSourcedId));
  if (!enrollments.rows.length) delete files["enrollments.csv"];
}
