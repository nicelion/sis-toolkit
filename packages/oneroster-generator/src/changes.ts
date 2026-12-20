import type { AuthoredFileSet, DataFilename } from "@nicelion/oneroster";
import { canonicalJson } from "./snapshot.js";

/** One authored row of any supported file. */
export type RosterRow = NonNullable<AuthoredFileSet["files"][keyof AuthoredFileSet["files"]]>["rows"][number];

/** A net difference identified within one file. */
export interface RecordChange {
  /** OneRoster data filename. */
  file: DataFilename;
  /** Row identity in this file. */
  sourcedId: string;
  /** Previous record, absent for additions. */
  before?: RosterRow;
  /** Proposed record, absent for removals. */
  after?: RosterRow;
}

/** Counts for the union of both revisions' row identities. */
export interface ChangeCounts {
  /** New rows. */
  added: number;
  /** Changed rows retaining identity. */
  updated: number;
  /** Rows no longer present. */
  removed: number;
  /** Rows with identical values. */
  unchanged: number;
}

// Both absent and empty list fields serialize as a blank CSV cell.
function comparableRow(row: RosterRow) {
  return canonicalJson(Object.fromEntries(Object.entries(row)
    .filter(([, value]) => !Array.isArray(value) || value.length > 0)));
}

/** Compare bulk records by file and sourced ID, ignoring object property order. */
export function compareRosters(before: AuthoredFileSet, after: AuthoredFileSet): {
  /** Before and after values for changed rows. */
  changes: RecordChange[];
  /** Counts including unchanged rows for each supplied file. */
  summary: Partial<Record<DataFilename, ChangeCounts>>;
} {
  const changes: RecordChange[] = [];
  const summary: Partial<Record<DataFilename, ChangeCounts>> = {};
  const files = Object.keys({ ...before.files, ...after.files }).sort() as (keyof AuthoredFileSet["files"])[];
  for (const file of files) {
    const counts = summary[file] = { added: 0, updated: 0, removed: 0, unchanged: 0 };
    const previous = new Map<string, RosterRow>();
    for (const row of before.files[file]?.rows ?? []) previous.set(row.sourcedId, row);
    for (const row of after.files[file]?.rows ?? []) {
      const { sourcedId } = row;
      const old = previous.get(sourcedId);
      if (!old) {
        counts.added++;
        changes.push({ file, sourcedId, after: row });
      } else if (comparableRow(old) !== comparableRow(row)) {
        counts.updated++;
        changes.push({ file, sourcedId, before: old, after: row });
      } else counts.unchanged++;
      previous.delete(sourcedId);
    }
    counts.removed = previous.size;
    for (const [sourcedId, row] of previous) changes.push({ file, sourcedId, before: row });
  }
  return { changes, summary };
}
