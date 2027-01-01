import { subjectAreas } from "./subject-areas.js";
import type { SubjectArea } from "./types.js";

export { scedVersion } from "./subject-areas.js";
export type { Course, SubjectArea } from "./types.js";

/** Looks up a two-digit subject area code or the subject prefix of a five-digit course code. */
export function getSubjectArea(code: string): SubjectArea | undefined {
  if (typeof code !== "string" || !/^(?:[0-9]{2}|[0-9]{5})$/.test(code)) {
    return undefined;
  }

  return subjectAreas[code.slice(0, 2)];
}
