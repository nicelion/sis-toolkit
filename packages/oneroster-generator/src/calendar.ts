import type { GeneratorDiagnostic } from "./config.js";
import { z } from "zod";

export const session = z.strictObject({
  title: z.string().refine(value => value.trim().length > 0),
  startDate: z.iso.date(),
  endDate: z.iso.date()
});

export const calendar = session.partial().extend({
  year: z.string().regex(/^\d{4}$/).optional(),
  terms: z.array(session.extend({
    parent: z.string().min(1).optional(),
    type: z.enum(["semester", "gradingPeriod", "term"]).optional()
  })).min(1).optional()
});

export function resolveCalendar(input: z.infer<typeof calendar> = {}) {
  const startDate = input.startDate ?? "2025-08-01";
  const endDate = input.endDate ?? "2026-06-30";
  return {
    title: input.title ?? startDate.slice(0, 4) + "-" + endDate.slice(0, 4),
    startDate,
    endDate,
    year: input.year ?? endDate.slice(0, 4),
    terms: input.terms ?? [{ title: "Fall Term", startDate: "2025-08-01", endDate: "2025-12-20" }]
  };
}

export function checkCalendar(
  { startDate, endDate, terms }: ReturnType<typeof resolveCalendar>,
  diagnostics: GeneratorDiagnostic[]
) {
  function error(path: string, message: string) {
    diagnostics.push({ severity: "error", code: "invalid_calendar", path: "calendar." + path, message });
  }
  if (startDate >= endDate) error("endDate", "The school year must end after it starts.");
  const titles = new Set<string>();
  const byTitle = new Map(terms.map(term => [term.title, term]));
  terms.forEach((term, index) => {
    const path = "terms[" + index + "].";
    if (titles.has(term.title)) error(path + "title", "Use unique term names for class assignments.");
    titles.add(term.title);
    const seen = new Set([term.title]);
    let child = term;
    while (child.parent) {
      const parent = byTitle.get(child.parent);
      if (!parent || seen.has(parent.title) || parent.startDate > child.startDate || parent.endDate < child.endDate) {
        error(path + "parent", "Choose an enclosing session without circular parent references.");
        break;
      }
      seen.add(parent.title);
      child = parent;
    }
    if (term.startDate >= term.endDate) error(path + "endDate", "A term must end after it starts.");
    if (term.startDate < startDate) error(path + "startDate", "A term cannot start before the school year.");
    if (term.endDate > endDate) error(path + "endDate", "A term cannot end after the school year.");
  });
}
