import type { ParsedRow } from "./schema.js";
import type { Issue } from "./diagnostics.js";
import { ScaleChecks } from "./scales.js";
import { z } from "zod";
import { date, extension, id, standardFields } from "./common.js";

export const gradebook = {
  "categories.csv": z.object({
    ...standardFields("categories"),
    title: z.string().min(1),
    weight: z.int().min(0).max(100).optional()
  }),
  "lineItems.csv": z
    .object({
      ...standardFields("lineItems"),
      title: z.string().min(1),
      description: z.string().optional(),
      assignDate: date,
      dueDate: date,
      classSourcedId: id<"classes">(),
      categorySourcedId: id<"categories">(),
      academicSessionSourcedId: id<"academicSessions">(),
      resultValueMin: z.number().optional(),
      resultValueMax: z.number().optional(),
      schoolSourcedId: id<"orgs">()
    })
    .refine((row) => row.dueDate >= row.assignDate, { path: ["dueDate"] })
    .refine(
      ({ resultValueMin, resultValueMax }) =>
        resultValueMin === undefined || resultValueMax === undefined || resultValueMin <= resultValueMax,
      { path: ["resultValueMax"] }
    ),
  "results.csv": z.object({
    ...standardFields("results"),
    lineItemSourcedId: id<"lineItems">(),
    studentSourcedId: id<"users">(),
    scoreStatus: z.union([
      z.enum(["exempt", "fully graded", "not submitted", "partially graded", "submitted"]),
      extension
    ]),
    score: z.number().optional(),
    scoreDate: date,
    comment: z.string().optional(),
    textScore: z.string().optional(),
    classSourcedId: id<"classes">().optional(),
    inProgress: z.boolean().optional(),
    incomplete: z.boolean().optional(),
    late: z.boolean().optional(),
    missing: z.boolean().optional()
  })
};

export class ResultChecks {
  private lineItems = new Map<string, z.output<(typeof gradebook)["lineItems.csv"]>>();
  private scales = new ScaleChecks();
  private results: (z.output<(typeof gradebook)["results.csv"]> & { record: number })[] = [];

  add(row: ParsedRow, record: number) {
    if ("scoreScaleValue" in row) this.scales.add(row);
    if ("scoreScaleSourcedId" in row) this.scales.link(row);
    if ("assignDate" in row) this.lineItems.set(row.sourcedId, row);
    if ("scoreStatus" in row) this.results.push({ ...row, record });
  }

  resolve(issue: Issue) {
    for (const { sourcedId, textScore, lineItemSourcedId, classSourcedId, score, record } of this.results) {
      if (textScore && !this.scales.accepts(sourcedId, lineItemSourcedId, textScore)) {
        issue("score_scale_mismatch", "Text score must occur in an assigned scale.", record, "textScore");
      }
      const item = this.lineItems.get(lineItemSourcedId);
      if (item && classSourcedId && item.classSourcedId !== classSourcedId) {
        issue(
          "class_mismatch",
          "Result and line item must identify the same class.",
          record,
          "classSourcedId"
        );
      }
      if (
        item &&
        score !== undefined &&
        (score < (item.resultValueMin ?? -Infinity) || score > (item.resultValueMax ?? Infinity))
      ) {
        issue("score_out_of_range", "Score falls outside the line item bounds.", record, "score");
      }
    }
  }
}
