import type { Issue } from "./diagnostics.js";
import { z } from "zod";
import { date, extension, id, standardFields } from "./common.js";

export const enrollment = z
  .object({
    ...standardFields("enrollments"),
    classSourcedId: id<"classes">(),
    schoolSourcedId: id<"orgs">(),
    userSourcedId: id<"users">(),
    role: z.union([z.enum(["administrator", "proctor", "student", "teacher"]), extension]),
    primary: z.boolean().optional(),
    beginDate: date.optional(),
    endDate: date.optional()
  })
  .refine((row) => row.role === "teacher" || row.primary === undefined, { path: ["primary"] })
  .refine((row) => !row.beginDate || !row.endDate || row.beginDate < row.endDate, { path: ["endDate"] });

type Enrollment = z.output<typeof enrollment>;
type Term = { startDate: string; endDate: string };

export class EnrollmentChecks {
  readonly terms = new Map<string, Term>();
  readonly classes = new Map<string, string[]>();
  readonly rows: { row: Enrollment; record: number }[] = [];

  resolve(issue: Issue) {
    const primary = this.rows.filter(({ row }) => row.primary && row.status !== "tobedeleted");
    primary.sort((a, b) => (a.row.beginDate ?? "").localeCompare(b.row.beginDate ?? ""));
    const latest = new Map<string, Enrollment>();
    for (const { row, record } of primary) {
      const previous = latest.get(row.classSourcedId);
      if (
        previous &&
        previous.userSourcedId !== row.userSourcedId &&
        (!previous.endDate || !row.beginDate || row.beginDate < previous.endDate)
      )
        issue("duplicate_primary", "Primary teachers cannot overlap in the same class.", record, "primary");
      if (!previous || (previous.endDate && (!row.endDate || previous.endDate < row.endDate)))
        latest.set(row.classSourcedId, row);
    }
    for (const { row, record } of this.rows) {
      const terms = this.classes.get(row.classSourcedId)?.map((id) => this.terms.get(id));
      // An external term could cover either boundary in a partial Delta.
      if (!terms || terms.some((term) => !term)) continue;
      const { beginDate, endDate } = row;
      if (beginDate && !terms.some((term) => term && term.startDate <= beginDate && beginDate < term.endDate))
        issue("outside_term", "Enrollment must begin during a class term.", record, "beginDate");
      if (endDate && !terms.some((term) => term && term.startDate < endDate && endDate <= term.endDate))
        issue("outside_term", "Enrollment must end within a class term.", record, "endDate");
    }
  }
}
