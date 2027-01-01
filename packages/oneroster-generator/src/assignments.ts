import type { AuthoredFileSet } from "@nicelion/oneroster";
import type { EntityFields } from "./entities.js";
import type { OperationContext } from "./scenario.js";

type Dates = { beginDate?: string; endDate?: string };

/** Check inclusive start and exclusive end dates on a role or enrollment. */
export function activeOn(row: Dates, date: string) {
  return (!row.beginDate || row.beginDate <= date) && (!row.endDate || date < row.endDate);
}

/** Index the academic term ranges for each class in a roster. */
export function classTerms({ files }: AuthoredFileSet) {
  const sessions = new Map(files["academicSessions.csv"]?.rows.map(row => [row.sourcedId, row]));
  return new Map(files["classes.csv"]?.rows.map(section => [
    section.sourcedId, section.termSourcedIds.flatMap(id => {
      const term = sessions.get(id);
      return term ? [{
        /** Inclusive term start. */
        beginDate: term.startDate,
        /** Exclusive term end. */
        endDate: term.endDate
      }] : [];
    })
  ]));
}

/** Latest end date among the class terms active on the specified date. */
export function classTermEndOn(classId: string, date: string, terms: ReturnType<typeof classTerms>) {
  return terms.get(classId)?.filter(term => activeOn(term, date)).map(term => term.endDate).sort().at(-1);
}

/** Check both assignment dates and the class schedule for an enrollment. */
export function activeEnrollment(row: Dates & { classSourcedId: string }, date: string, terms: ReturnType<typeof classTerms>) {
  return activeOn(row, date) && !!terms.get(row.classSourcedId)?.some(term => activeOn(term, date));
}

export function endAssignment(context: OperationContext, row: Dates) {
  if (row.beginDate === context.effectiveDate) {
    context.fail("empty_assignment", "Cannot end assignment history on the day it begins. Choose a later Effective date.");
    return false;
  }
  row.endDate = context.effectiveDate;
  return true;
}

export function assignmentId({ draft: { settings }, ids }: OperationContext, kind: "role" | "enrollment", schoolId: string, suffix: string) {
  const school = settings.schools.find(row => row.sourcedId === schoolId);
  return ids.allocate(kind, (settings.idPrefixes?.[kind] ?? kind) + "-" + suffix, {
    seed: settings.seed, year: settings.calendar.year, idFormats: school?.idFormats ?? settings.idFormats,
    districtAbbreviation: settings.district?.abbreviation, schoolAbbreviation: school?.abbreviation
  });
}

export function addRole(context: OperationContext, fields: EntityFields<"role"> & { beginDate: string }) {
  const roles = context.draft.roster.files["roles.csv"]?.rows ?? [];
  const sourcedId = assignmentId(context, "role", fields.orgSourcedId, fields.userSourcedId);
  if (fields.roleType === "primary") {
    for (const row of roles) {
      if (row.userSourcedId === fields.userSourcedId && row.orgSourcedId === fields.orgSourcedId &&
          row.roleType === "primary" && row.endDate && row.endDate <= fields.beginDate) row.roleType = "secondary";
    }
  }
  context.draft.roster.files["roles.csv"] = { mode: "bulk", rows: [...roles, { ...fields, sourcedId }] };
}
