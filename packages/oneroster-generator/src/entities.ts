import { createOneRoster, type AuthoredFileSet } from "@nicelion/oneroster";
import { planCourses } from "./courses.js";
import type { Result } from "./config.js";
import type { CreationContext, CreatedRecords } from "./creation.js";
import { IdAllocator, IdError, files } from "./identity.js";

/** Entity kinds created from individual CSV fields. Use arrivals for users and linked roles. */
export type EntityKind = "district" | "school" | "schoolYear" | "term" | "course" | "class" | "role" | "enrollment";

type Row<K extends EntityKind> = NonNullable<AuthoredFileSet["files"][typeof files[K]]>["rows"][number];
/** Authored fields for one bulk row. Supply references from the current roster. Omit sourcedId for allocation. */
export type EntityFields<K extends EntityKind> = Omit<Row<K>, "sourcedId" | "status" | "dateLastModified" | "type"> & {
  /** Fixed ID reserved in the appropriate file. */
  sourcedId?: string;
};

/** Serializable request to add one record. */
export type EntityOperation = {
  [K in EntityKind]: {
    /** Entity to add. */
    kind: K;
    /** Explicit fields and references. */
    fields: EntityFields<K>;
  };
}[EntityKind];

/** Build a district organization. */
export function createOrganization(fields: EntityFields<"district">): EntityOperation { return { kind: "district", fields }; }
/** Build a school organization. */
export function createSchool(fields: EntityFields<"school">): EntityOperation { return { kind: "school", fields }; }
/** Build a school year. */
export function createSchoolYear(fields: EntityFields<"schoolYear">): EntityOperation { return { kind: "schoolYear", fields }; }
/** Build a term under an existing school year. */
export function createTerm(fields: EntityFields<"term">): EntityOperation { return { kind: "term", fields }; }
/** Build a course at an existing organization. */
export function createCourse(fields: EntityFields<"course">): EntityOperation { return { kind: "course", fields }; }
/** Build a class for a course and terms. */
export function createClass(fields: EntityFields<"class">): EntityOperation { return { kind: "class", fields }; }
/** Build an additional role for an existing user. */
export function createRole(fields: EntityFields<"role">): EntityOperation { return { kind: "role", fields }; }
/** Build an enrollment for an existing user and class. */
export function createEnrollment(fields: EntityFields<"enrollment">): EntityOperation { return { kind: "enrollment", fields }; }

export function appendEntity(context: CreationContext, op: EntityOperation, ids: IdAllocator, abbreviation?: string): Result<CreatedRecords> {
  const settings = structuredClone(context.settings);
  const { kind, fields } = op;
  function invalid(path: string): Result<never> {
    return { valid: false, diagnostics: [{
      code: "invalid_entity", path, severity: "error", message: "Supply valid fields and matching references for this entity."
    }] };
  }
  if (!Object.hasOwn(files, kind) || String(files[kind]) === "users.csv") return invalid("kind");
  if (!fields || typeof fields !== "object" || Array.isArray(fields) ||
    "type" in fields || "status" in fields || "dateLastModified" in fields) return invalid("fields");
  const file = files[kind];
  const roster = structuredClone(context.roster);
  const rows = roster.files[file]?.rows ?? [];
  if (kind === "enrollment" && !roster.files["classes.csv"]?.rows.some(row =>
    row.sourcedId === fields.classSourcedId && row.schoolSourcedId === fields.schoolSourcedId
  )) return invalid("fields.classSourcedId");
  if (kind === "school" && fields.parentSourcedId && !roster.files["orgs.csv"]?.rows.some(row =>
    row.type === "district" && row.sourcedId === fields.parentSourcedId
  )) return invalid("fields.parentSourcedId");
  if (kind === "term" && !roster.files["academicSessions.csv"]?.rows.some(row =>
    row.type === "schoolYear" && row.sourcedId === fields.parentSourcedId && row.schoolYear === fields.schoolYear &&
    row.startDate <= fields.startDate && fields.endDate <= row.endDate
  )) return invalid("fields.parentSourcedId");
  const org = "schoolSourcedId" in fields ? fields.schoolSourcedId : "orgSourcedId" in fields ? fields.orgSourcedId : undefined;
  const school = org && settings.schools.find(plan => plan.sourcedId === org);
  const prefix = settings.idPrefixes?.[kind] ?? kind;
  const suffix = kind === "role" ? fields.userSourcedId
    : kind === "enrollment" ? fields.classSourcedId + "-" + fields.userSourcedId
    : kind === "schoolYear" ? fields.schoolYear : "1";
  let sourcedId = fields.sourcedId;
  try {
    if (sourcedId !== undefined) ids.reserve(kind, sourcedId, "fields.sourcedId");
    else sourcedId = ids.allocate(kind, prefix + "-" + suffix, {
      seed: settings.seed, year: "schoolYear" in fields ? fields.schoolYear : settings.calendar.year,
      idFormats: school ? school.idFormats : settings.idFormats,
      districtAbbreviation: settings.district?.abbreviation, schoolAbbreviation: school ? school.abbreviation : abbreviation
    });
  } catch (error) {
    if (error instanceof IdError) return { valid: false, diagnostics: [error.diagnostic] };
    throw error;
  }
  const type = file === "orgs.csv" || file === "academicSessions.csv" ? { type: kind } : {};
  const row = { ...structuredClone(fields), ...type, sourcedId };
  Object.assign(roster.files, { [file]: { mode: "bulk", rows: [...rows, row] } });
  if (kind === "school") {
    const { defaults } = settings;
    const courses = planCourses(defaults.counts, defaults.courses, defaults.terms, settings.seed, settings.schools.length, defaults.grades);
    const counts = { ...defaults.counts, classes: courses.reduce((sum, course) => sum + course.sections, 0) };
    settings.schools.push({ ...defaults, sourcedId, name: fields.name, idFormats: settings.idFormats, counts, courses });
  }
  const checked = createOneRoster({ version: "1.2" }).validate(roster);
  return checked.valid
    ? { valid: true, data: { roster, settings, families: structuredClone(context.families), reservations: ids.snapshot() }, diagnostics: checked.diagnostics }
    : { valid: false, diagnostics: checked.diagnostics };
}
