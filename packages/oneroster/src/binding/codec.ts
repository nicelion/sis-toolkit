import { mappings } from "./scales.js";
import { identityCodecs } from "./identity.js";
import type { SupportedFile } from "./schema.js";

import { boolean, list, text, type CellCodec } from "./cells.js";

function numeric(pattern: RegExp): CellCodec {
  return {
    decode: (raw) => (pattern.test(raw) ? Number(raw) : raw || undefined),
    encode: text.encode
  };
}

export const float = numeric(/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[Ee][+-]?\d+)?$/);

const codecs: Record<SupportedFile, Record<string, CellCodec>> = {
  "classResources.csv": {},
  "courseResources.csv": {},
  "userResources.csv": {},
  "resources.csv": { roles: list },
  "academicSessions.csv": {},
  "courses.csv": { grades: list, subjects: list, subjectCodes: list },
  "classes.csv": {
    grades: list,
    termSourcedIds: list,
    subjects: list,
    subjectCodes: list,
    periods: list
  },
  "scoreScales.csv": { scoreScaleValue: mappings },
  "lineItemScoreScales.csv": {},
  "resultScoreScales.csv": {},
  "lineItemLearningObjectiveIds.csv": {},
  "resultLearningObjectiveIds.csv": { score: float },
  "categories.csv": { weight: numeric(/^[+-]?\d+$/) },
  "lineItems.csv": { resultValueMin: float, resultValueMax: float },
  "results.csv": { score: float, inProgress: boolean, incomplete: boolean, late: boolean, missing: boolean },
  ...identityCodecs,
  "enrollments.csv": { primary: boolean },
  "orgs.csv": {}
};

function codec(name: SupportedFile, field: string) {
  return codecs[name][field] ?? text;
}

export function decodeRow(name: SupportedFile, values: Record<string, string>) {
  return Object.fromEntries(Object.entries(values).map(([key, raw]) => [key, codec(name, key).decode(raw)]));
}

export function encodeRow(name: SupportedFile, values: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(values).map(([key, value]) => [key, codec(name, key).encode(value)])
  );
}
