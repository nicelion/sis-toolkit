import { z } from "zod";
import { extension, id, standardFields } from "./common.js";
import type { CellCodec } from "./cells.js";

const objective = {
  source: z.union([z.enum(["case", "unknown"]), extension]),
  learningObjectiveId: z.string().min(1)
};

const uuid = z.uuid();
function validObjective({ source, learningObjectiveId }: z.output<z.ZodObject<typeof objective>>) {
  return (
    source !== "case" ||
    (/^urn:uuid:/i.test(learningObjectiveId) && uuid.safeParse(learningObjectiveId.slice(9)).success)
  );
}

const side = z
  .string()
  .regex(/^[^,:{}\r\ud800-\udfff]+$/u)
  .refine((value) => value.trim().length > 0);
const mapping = z.object({ left: side, right: side });
export const mappings: CellCodec = {
  decode: (raw) =>
    raw.split(",").map((part) => {
      const match = /^\{([^:{}]+):([^:{}]+)\}$/.exec(part);
      return match && { left: match[1], right: match[2] };
    }),
  encode: (value) =>
    (value as z.output<typeof mapping>[]).map(({ left, right }) => `{${left}:${right}}`).join(",")
};

export const scales = {
  "scoreScales.csv": z.object({
    ...standardFields("scoreScales"),
    title: z.string().min(1),
    type: z.string().min(1),
    orgSourcedId: id<"orgs">(),
    courseSourcedId: id<"courses">(),
    classSourcedId: id<"classes">(),
    scoreScaleValue: z.array(mapping).min(1)
  }),
  "lineItemScoreScales.csv": z.object({
    ...standardFields("lineItemScoreScales"),
    title: z.string().optional(),
    lineItemSourcedId: id<"lineItems">(),
    scoreScaleSourcedId: id<"scoreScales">()
  }),
  "resultScoreScales.csv": z.object({
    ...standardFields("resultScoreScales"),
    title: z.string().optional(),
    resultSourcedId: id<"results">(),
    scoreScaleSourcedId: id<"scoreScales">()
  }),
  "lineItemLearningObjectiveIds.csv": z
    .object({
      ...standardFields("lineItemLearningObjectiveIds"),
      lineItemSourcedId: id<"lineItems">(),
      ...objective
    })
    .refine(validObjective, { path: ["learningObjectiveId"] }),
  "resultLearningObjectiveIds.csv": z
    .object({
      ...standardFields("resultLearningObjectiveIds"),
      resultSourcedId: id<"results">(),
      ...objective,
      score: z.number().optional(),
      textScore: z.string().optional()
    })
    .refine(validObjective, { path: ["learningObjectiveId"] })
};

const numericRange = /^([+-]?\d+(?:\.\d+)?)\s*-\s*([+-]?\d+(?:\.\d+)?)$/;
function includesScore(labels: Set<string>, text: string) {
  if (labels.has(text)) return true;
  const score = Number(text);
  if (!text.trim() || !Number.isFinite(score)) return false;
  for (const label of labels) {
    const bounds = numericRange.exec(label);
    if (bounds && Number(bounds[1]) <= score && score <= Number(bounds[2])) return true;
  }
  return false;
}

export class ScaleChecks {
  private labels = new Map<string, Set<string>>();
  private byResult = new Map<string, string[]>();
  private byItem = new Map<string, string[]>();

  add(row: z.output<(typeof scales)["scoreScales.csv"]>) {
    this.labels.set(
      row.sourcedId,
      new Set(row.scoreScaleValue.flatMap(({ left, right }) => [left.trim(), right.trim()]))
    );
  }

  link(row: z.output<(typeof scales)["lineItemScoreScales.csv" | "resultScoreScales.csv"]>) {
    if (row.status === "tobedeleted") return;
    const links = "resultSourcedId" in row ? this.byResult : this.byItem;
    const key = "resultSourcedId" in row ? row.resultSourcedId : row.lineItemSourcedId;
    const ids = links.get(key) ?? [];
    ids.push(row.scoreScaleSourcedId);
    links.set(key, ids);
  }

  accepts(result: string, item: string, text: string) {
    const ids = [...(this.byResult.get(result) ?? []), ...(this.byItem.get(item) ?? [])];
    // An external Delta scale may still supply the value.
    return (
      !ids.length ||
      ids.some((id) => {
        const labels = this.labels.get(id);
        return !labels || includesScore(labels, text);
      })
    );
  }
}
