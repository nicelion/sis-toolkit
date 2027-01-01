import { reference, type TemporaryReference } from "./references.js";
import { z } from "zod";
import { checkCalendar, session } from "./calendar.js";
import type { GeneratorDiagnostic } from "./config.js";
import type { OperationContext } from "./scenario.js";

const named = session.extend({ ref: z.string().optional() });
const create = named.extend({
  kind: z.literal("create-school-year"),
  terms: z.array(named).min(1).readonly()
});

/** Append a dated school year and its terms. The year number comes from the end date. */
export interface CreateSchoolYear {
  /** Add a calendar without changing the prior schedule. */
  kind: "create-school-year";
  /** Temporary name scoped to this scenario. */
  ref?: string;
  /** Name for the year. */
  title: string;
  /** Inclusive calendar date. */
  startDate: string;
  /** Exclusive calendar date. */
  endDate: string;
  /** Ordered terms within this year. */
  terms: readonly {
    /** Temporary name scoped to this scenario. */
    ref?: string;
    /** Unique name within the year. */
    title: string;
    /** Inclusive term start. */
    startDate: string;
    /** Exclusive term end. */
    endDate: string;
  }[];
}

function allocate({ draft: { settings }, ids }: OperationContext,
  kind: "schoolYear" | "term" | "course" | "class", year: string, defaultPrefix: string, ordinal?: number, org?: string) {
  const school = org ? settings.schools.find(row => row.sourcedId === org) : undefined;
  const prefix = settings.idPrefixes?.[kind];
  const base = prefix ? prefix + "-" + year : defaultPrefix;
  return ids.allocate(kind, ordinal ? base + "-" + ordinal : base, {
    seed: settings.seed, year, idFormats: school?.idFormats ?? settings.idFormats, schoolAbbreviation: school?.abbreviation,
    districtAbbreviation: settings.district?.abbreviation
  });
}

export function addSchoolYear(context: OperationContext, operation: CreateSchoolYear) {
  if (!create.safeParse(operation).success) return context.fail("invalid_calendar", "Supply a school year and dated terms.");
  const { title, startDate, endDate, terms } = operation;
  const schoolYear = endDate.slice(0, 4);
  if (context.calendar.yearId) return context.fail("operation_conflict", "Create only one school year per scenario.");
  const issues: GeneratorDiagnostic[] = [];
  checkCalendar({ title, startDate, endDate, terms: [...terms], year: schoolYear }, issues);
  for (const issue of issues) context.fail(issue.code, issue.message, issue.path?.replace(/^calendar\./, ""));
  if (issues.length) return;

  const sourcedId = allocate(context, "schoolYear", schoolYear, "school-year-" + schoolYear);
  const files = context.draft.roster.files;
  const rows = [...(files["academicSessions.csv"]?.rows ?? [])];
  rows.push({ title, startDate, endDate, type: "schoolYear", schoolYear, sourcedId });
  context.references.bind(context, operation.ref, "schoolYear", sourcedId);
  for (const [index, { ref, ...term }] of terms.entries()) {
    const termId = allocate(context, "term", schoolYear, sourcedId + "-term", index + 1);
    context.references.bind(context, ref, "term", termId, `terms[${index}].ref`);
    rows.push({ ...term, type: "term", schoolYear, parentSourcedId: sourcedId,
      sourcedId: termId });
  }
  files["academicSessions.csv"] = { mode: "bulk", rows };
  context.calendar.yearId = sourcedId;
}

const id = z.string().min(1);
const mappings = <T extends z.ZodType>(reference: T) => z.array(z.strictObject({
  sourceTermId: id, destinationTerms: z.array(reference).min(1).readonly()
})).min(1).readonly();
const copy = z.strictObject({
  kind: z.literal("copy-class-schedule"),
  sourceYearId: id,
  destination: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("created"), yearId: reference.optional(), termMappings: mappings(z.union([z.int().nonnegative(), reference])) }),
    z.strictObject({ kind: z.literal("saved"), yearId: id, termMappings: mappings(id) })
  ])
});

/** Assign classes in one source term to one or more destination terms. */
export interface TermMapping<T> {
  /** Existing term sourced ID. */
  sourceTermId: string;
  /** Selected term IDs or zero-based indexes, in order. */
  destinationTerms: readonly T[];
}

/** Copy selected sections to saved term IDs or zero-based indexes in the new year. */
export interface CopyClassSchedule {
  /** Copy courses and classes without enrollments. */
  kind: "copy-class-schedule";
  /** Existing school year sourced ID. */
  sourceYearId: string;
  /** Map source terms to a previously created year in this scenario or to a saved year. */
  destination:
    | {
        /** Use the year added earlier in the same scenario. */
        kind: "created";
        /** Optionally identify the new year by its temporary name. */
        yearId?: TemporaryReference;
        /** Select new terms by temporary name or zero-based index. */
        termMappings: readonly TermMapping<number | TemporaryReference>[];
      }
    | {
        /** Use an existing year. */
        kind: "saved";
        /** Destination school year sourced ID. */
        yearId: string;
        /** Select saved terms by sourced ID. */
        termMappings: readonly TermMapping<string>[];
      };
}

export function copySchedule(context: OperationContext, operation: CopyClassSchedule) {
  if (!copy.safeParse(operation).success) return context.fail("invalid_mapping", "Map source terms to destination terms.");
  const files = context.draft.roster.files;
  const sessions = files["academicSessions.csv"]?.rows ?? [];
  const { sourceYearId, destination } = operation;
  const yearId = destination.kind === "saved" ? destination.yearId
    : destination.yearId ? context.references.resolve(context, destination.yearId, "schoolYear", "destination.yearId")
    : context.calendar.yearId;
  if (destination.yearId && !yearId) return;
  const target = sessions.find(row => row.type === "schoolYear" && row.sourcedId === yearId);
  if (!target) return context.fail("invalid_year", "Choose or create the destination school year.", "destination");
  if (sourceYearId === yearId) return context.fail("invalid_year", "Choose a destination school year different from the source.");
  if (!sessions.some(row => row.type === "schoolYear" && row.sourcedId === sourceYearId))
    return context.fail("invalid_year", "Choose a saved source school year.", "sourceYearId");
  const origin = sessions.filter(row => row.type === "term" && row.parentSourcedId === sourceYearId);
  const terms = sessions.filter(row => row.type === "term" && row.parentSourcedId === yearId);
  const termMappings = destination.kind === "saved" ? destination.termMappings :
    destination.termMappings.map(({ sourceTermId, destinationTerms }, i) => ({
      sourceTermId, destinationTerms: destinationTerms.map((value, j) => typeof value === "number"
        ? terms[value]?.sourcedId ?? ""
        : context.references.resolve(context, value, "term", `destination.termMappings[${i}].destinationTerms[${j}]`) ?? "")
    }));
  if (context.diagnostics.some(issue => issue.operationIndex === context.index && issue.severity === "error")) return;
  operation.destination = { kind: "saved", yearId: target.sourcedId, termMappings };
  const mapped = new Map<string, Set<string>>();
  for (const { sourceTermId, destinationTerms } of termMappings) {
    if (!origin.some(row => row.sourcedId === sourceTermId))
      return context.fail("invalid_mapping", "Choose a term from the source school year.", "destination.termMappings");
    if (destinationTerms.some(id => !terms.some(row => row.sourcedId === id)))
      return context.fail("invalid_mapping", "Choose terms from the destination school year.", "destination.termMappings");
    const ids = mapped.get(sourceTermId) ?? new Set<string>();
    for (const term of destinationTerms) ids.add(term);
    mapped.set(sourceTermId, ids);
  }

  const courses = files["courses.csv"]?.rows ?? [];
  const classes = files["classes.csv"]?.rows ?? [];
  const source = courses.filter(row => row.schoolYearSourcedId === sourceYearId);
  const sourceIds = new Set(source.map(row => row.sourcedId));
  const sections = classes.flatMap(row => {
    if (!sourceIds.has(row.courseSourcedId)) return [];
    const ids = new Set(row.termSourcedIds.flatMap(term => [...(mapped.get(term) ?? [])]));
    return ids.size ? [{ row, termSourcedIds: [...ids] }] : [];
  });
  if (!sections.length) return context.fail("empty_schedule", "Map a source term with classes to at least one destination term.");
  const selected = new Set(sections.map(({ row }) => row.courseSourcedId));
  const courseIds = new Map<string, string>();
  const copied = source.filter(row => selected.has(row.sourcedId)).map((row, i) => {
    const sourcedId = allocate(context, "course", target.schoolYear, "copy-course-" + target.schoolYear, i + 1, row.orgSourcedId);
    courseIds.set(row.sourcedId, sourcedId);
    return { ...row, sourcedId, schoolYearSourcedId: target.sourcedId };
  });
  const scheduled = sections.map(({ row, termSourcedIds }, i) => ({
    ...row, termSourcedIds, courseSourcedId: courseIds.get(row.courseSourcedId)!,
    sourcedId: allocate(context, "class", target.schoolYear, "copy-class-" + target.schoolYear, i + 1, row.schoolSourcedId)
  }));
  files["courses.csv"] = { mode: "bulk", rows: [...courses, ...copied] };
  files["classes.csv"] = { mode: "bulk", rows: [...classes, ...scheduled] };
}
