import { createOneRoster, type AuthoredFileSet, type DataFilename } from "@nicelion/oneroster";
import { compareRosters, type ChangeCounts, type RecordChange } from "./changes.js";
import type { Result } from "./config.js";
import { removeRecord } from "./deletion.js";
import { validateSnapshot, type Snapshot } from "./snapshot.js";

/** A complete test exchange and its impact on the source roster. */
export interface BulkOmissionExport {
  /** Detached bulk records ready for the CSV writer. */
  roster: AuthoredFileSet;
  /** Removed user, assignments and repaired agent references. */
  changes: RecordChange[];
  /** Counts for each file in the source roster. */
  summary: Partial<Record<DataFilename, ChangeCounts>>;
}

/** Omit one user from a detached bulk export. The caller verifies prior publication. */
export function generateBulkOmission(source: Snapshot, userId: string): Result<BulkOmissionExport> {
  const start = validateSnapshot(source);
  if (!start.valid) return start;
  const roster = structuredClone(start.data.roster);
  const removed = removeRecord(roster, "users.csv", userId);
  if (!removed.valid) return {
    valid: false, diagnostics: removed.diagnostics.map(issue => ({ ...issue, path: "userId" }))
  };
  const checked = createOneRoster({ version: "1.2" }).validate(roster);
  if (!checked.valid) return { valid: false, diagnostics: checked.diagnostics };
  return {
    valid: true, diagnostics: [...start.diagnostics, ...checked.diagnostics],
    data: { roster, ...compareRosters(start.data.roster, roster) }
  };
}
