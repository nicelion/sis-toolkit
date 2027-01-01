import { createOneRoster, type AuthoredFileSet, type DataFilename } from "@nicelion/oneroster";
import { sha256 } from "@noble/hashes/sha2";
import { bytesToHex } from "@noble/hashes/utils";
import { z } from "zod";
import { invalidConfig, type Result } from "./config.js";
import { validateSnapshot, type Snapshot } from "./snapshot.js";

export const profileSchema = z.strictObject({
  periods: z.union([z.literal(false), z.record(z.string(), z.string().min(1))]).optional(),
  roles: z.record(z.string(), z.string().min(1)).optional(),
  enrollmentRoles: z.record(z.string(), z.string().min(1)).optional(),
  dates: z.boolean().optional(),
  metadata: z.boolean().optional(),
  elementary: z.enum(["both", "subjects", "homeroom"]).optional(),
  specials: z.boolean().optional(),
  courseOwner: z.enum(["school", "district"]).optional(),
  courseIdentity: z.enum(["annual", "persistent"]).optional()
});

/** Receiver representation only. Delivery and authentication belong to the caller. */
export interface ExchangeProfile {
  /** Replace individual period labels or omit all periods with false. */
  periods?: Record<string, string> | false;
  /** Map organization roles by saved role name. */
  roles?: Record<string, string>;
  /** Map enrollment roles independently from organization roles. */
  enrollmentRoles?: Record<string, string>;
  /** Include inclusive starts and exclusive ends by default. */
  dates?: boolean;
  /** Include saved metadata and the source class ID only when enabled. */
  metadata?: boolean;
  /** Classroom grades include homerooms and core subjects by default. */
  elementary?: "both" | "subjects" | "homeroom";
  /** Include related arts by default. */
  specials?: boolean;
  /** Schools own courses by default. District ownership shares catalog entries. */
  courseOwner?: "school" | "district";
  /** Annual by default. Persistent courses have no school year reference. */
  courseIdentity?: "annual" | "persistent";
}

/** Correspondence between a saved row and its representations in the same file. */
export interface ExchangeTrace {
  /** OneRoster CSV filename. */
  file: DataFilename;
  /** Saved row identity. */
  sourcedId: string;
  /** IDs in the exchange, empty for an omitted row. */
  exportedIds: string[];
  /** Excluded fields or reasons for excluding the row. */
  omissions: string[];
}

/** Detached bulk records for the OneRoster 1.2 writer. */
export interface Exchange {
  /** Source snapshot revision. */
  revisionId: string;
  /** Validated bulk representation. */
  roster: AuthoredFileSet;
  /** Mapping for every saved row. */
  trace: ExchangeTrace[];
}

// Composite IDs must fit the CSV binding even with maximum-length input IDs.
function identity(kind: string, ...parts: unknown[]) {
  return kind + "-" + bytesToHex(sha256(JSON.stringify(parts))).slice(0, 32);
}

type Row<F extends DataFilename> = NonNullable<AuthoredFileSet["files"][F]>["rows"][number];

/** Represent a saved district without running generation again. */
export function generateExchange(source: Snapshot, profile: ExchangeProfile = {}): Result<Exchange> {
  const parsed = profileSchema.safeParse(profile);
  if (!parsed.success) return invalidConfig(parsed.error);
  profile = parsed.data;
  const start = validateSnapshot(source);
  if (!start.valid) return start;
  const snapshot = start.data;
  const roster = structuredClone(snapshot.roster);
  const { files } = roster;
  const trace: ExchangeTrace[] = [];
  function record(file: DataFilename, sourcedId: string, exportedIds: string[], omissions: string[] = []) {
    const metadata = omittedMetadata.get(file + ":" + sourcedId);
    if (metadata) omissions.push(...metadata);
    trace.push({ file, sourcedId, exportedIds, omissions });
  }

  // Metadata on an imported or family-enabled baseline is opt-in too.
  const omittedMetadata = new Map<string, string[]>();
  if (!profile.metadata) {
    for (const [file, part] of Object.entries(files)) {
      for (const row of part.rows) {
        const keys = Object.keys(row).filter(k => k.startsWith("metadata."));
        if (keys.length) omittedMetadata.set(file + ":" + row.sourcedId, keys);
        for (const key of keys) Reflect.deleteProperty(row, key);
      }
    }
  }

  const sessions = new Map(files["academicSessions.csv"]?.rows.map(s => [s.sourcedId, s]));
  // Original allocation order survives scenario removals in the ID history.
  const planned = snapshot.settings.schools.flatMap(s => s.courses);
  const offerings = new Map(snapshot.reservations["courses.csv"]?.map((id, index) => [id, planned[index]]));
  const courses = new Map<string, Row<"courses.csv">>();
  // Classroom-core offerings with keepCohorts repeat the same classroom
  // membership. Use one of these saved rosters per school and grade span.
  const classrooms = new Set<string>();
  type Target = { id: string; homeroom: boolean };
  const courseIds = new Map<string, Target[]>();
  files["courses.csv"]?.rows.forEach(course => {
    const { sourcedId, schoolYearSourcedId } = course;
    const offering = offerings.get(sourcedId);
    const category = offering?.instructionalCategory;
    const classroom = category === "classroom-core";
    const span = JSON.stringify([course.orgSourcedId, course.grades, schoolYearSourcedId]);
    const targets: Target[] = [];
    const omissions: string[] = [];
    if (offering?.includeInExport === false) omissions.push("includeInExport");
    else if (category === "related-arts" && profile.specials === false) omissions.push("specials");
    else {
      if (classroom && offering?.keepCohorts && !classrooms.has(span) && profile.elementary !== "subjects") {
        classrooms.add(span);
        addCourse(true);
      }
      if (classroom && profile.elementary === "homeroom") {
        if (!targets.length) omissions.push("subjects");
        else for (const key of ["courseCode", "subjects", "subjectCodes"] as const) {
          if (course[key]?.length) omissions.push(key);
        }
      }
      else addCourse(false);
    }
    courseIds.set(sourcedId, targets);
    record("courses.csv", sourcedId, targets.map(t => t.id), omissions);

    function addCourse(homeroom: boolean) {
      const owner = profile.courseOwner === "district" ? snapshot.config.district!.sourcedId! : course.orgSourcedId;
      const key = homeroom ? ["homeroom", course.grades] : offering?.catalogId !== undefined
        ? ["catalog", offering.catalogId] : ["local", course.orgSourcedId, offering?.settingsId ?? sourcedId];
      const year = schoolYearSourcedId && sessions.get(schoolYearSourcedId)?.schoolYear;
      const id = identity("course", owner, key, profile.courseIdentity === "persistent" ? null : year);
      targets.push({ id, homeroom });
      const shared = courses.get(id);
      if (shared) {
        shared.grades = [...new Set([...(shared.grades ?? []), ...(course.grades ?? [])])];
        return;
      }
      const row = { ...course, sourcedId: id, orgSourcedId: owner };
      if (profile.courseIdentity === "persistent") {
        delete row.schoolYearSourcedId;
        omissions.push("schoolYearSourcedId");
      }
      if (homeroom) {
        row.title = "Homeroom " + course.grades?.join(" / ");
        delete row.courseCode;
        delete row.subjects;
        delete row.subjectCodes;
      }
      courses.set(id, row);
    }
  });
  if (files["courses.csv"]) files["courses.csv"].rows = [...courses.values()];

  const bounds = new Map<string, { startDate: string; endDate: string }>();
  const classIds = new Map<string, Target[]>();
  const labels = new Map(Object.entries(profile.periods || {}));
  const classes = files["classes.csv"];
  if (classes) classes.rows = classes.rows.flatMap(section => {
    const { sourcedId } = section;
    const terms = section.termSourcedIds.map(id => sessions.get(id)!);
    bounds.set(sourcedId, {
      startDate: terms.map(t => t.startDate).sort()[0]!,
      endDate: terms.map(t => t.endDate).sort().at(-1)!
    });
    const targets: Target[] = [];
    classIds.set(sourcedId, targets);
    const rows = (courseIds.get(section.courseSourcedId) ?? []).map(({ id, homeroom }) => {
      const year = section.termSourcedIds.map(term => sessions.get(term)?.schoolYear);
      const classId = identity(homeroom ? "homeroom" : "section", sourcedId, year);
      targets.push({ id: classId, homeroom });
      const row: Row<"classes.csv"> = { ...section, sourcedId: classId, courseSourcedId: id };
      if (profile.metadata) row["metadata.sourceId"] = sourcedId;
      if (profile.periods === false) delete row.periods;
      else if (profile.periods && row.periods) {
        row.periods = row.periods.map(p => labels.get(p) ?? p);
      }
      if (homeroom) {
        row.title = "Homeroom " + (row.location ?? row.classCode ?? sourcedId);
        row.classType = "homeroom";
        delete row.subjects;
        delete row.subjectCodes;
        delete row.periods;
        delete row.classCode;
      }
      return row;
    });
    const omissions = rows.length ? [] : ["course"];
    for (const key of ["classCode", "subjects", "subjectCodes", "periods"] as const) {
      if (rows.length && section[key]?.length && !rows.some(r => r[key]?.length)) omissions.push(key);
    }
    record("classes.csv", sourcedId, targets.map(t => t.id), omissions);
    return rows;
  });
  function date(row: { beginDate?: string; endDate?: string }, range: { startDate: string; endDate: string }) {
    if (profile.dates === false) {
      delete row.beginDate;
      delete row.endDate;
      return ["beginDate", "endDate"];
    }
    row.beginDate ??= range.startDate;
    row.endDate ??= range.endDate;
    return [];
  }
  const roles = new Map(Object.entries(profile.roles ?? {}));
  for (const row of files["roles.csv"]?.rows ?? []) {
    row.role = (roles.get(row.role) ?? row.role) as typeof row.role;
    record("roles.csv", row.sourcedId, [row.sourcedId], date(row, snapshot.settings.calendar));
  }
  const enrollmentRoles = new Map(Object.entries(profile.enrollmentRoles ?? {}));
  const seats = files["enrollments.csv"];
  if (seats) seats.rows = seats.rows.flatMap(seat => {
    const omissions = date(seat, bounds.get(seat.classSourcedId)!);
    seat.role = (enrollmentRoles.get(seat.role) ?? seat.role) as typeof seat.role;
    if (seat.role !== "teacher") delete seat.primary;
    const rows = (classIds.get(seat.classSourcedId) ?? []).map(({ id, homeroom }) => ({
      ...seat, classSourcedId: id, sourcedId: homeroom ? identity("membership", seat.sourcedId, id) : seat.sourcedId
    }));
    record("enrollments.csv", seat.sourcedId, rows.map(e => e.sourcedId), rows.length ? omissions : ["section"]);
    return rows;
  });
  for (const file of ["courses.csv", "classes.csv", "enrollments.csv"] as const) {
    if (!files[file]?.rows.length) delete files[file];
  }
  for (const [file, part] of Object.entries(files)) {
    if (file === "roles.csv" || file === "enrollments.csv" || file === "courses.csv" || file === "classes.csv") continue;
    for (const row of part.rows) record(file as DataFilename, row.sourcedId, [row.sourcedId]);
  }
  const checked = createOneRoster({ version: "1.2" }).validate(roster);
  if (!checked.valid) return { valid: false, diagnostics: checked.diagnostics };
  return { valid: true, diagnostics: checked.diagnostics, data: { revisionId: snapshot.revisionId, roster, trace } };
}
