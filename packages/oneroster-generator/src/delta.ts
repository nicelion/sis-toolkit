import { createOneRoster, type AuthoredFileSet, type DataFilename } from "@nicelion/oneroster";
import { compareRosters, type RosterRow } from "./changes.js";
import type { Result } from "./config.js";
import { validateSnapshot, type Snapshot } from "./snapshot.js";

/** Build a detached exchange of net changes since the receiver's saved revision. */
export function generateDelta(previous: Snapshot, current: Snapshot): Result<AuthoredFileSet> {
  const start = validateSnapshot(previous);
  if (!start.valid) return start;
  const end = validateSnapshot(current);
  if (!end.valid) return end;
  const from = start.data;
  const to = end.data;
  if (from.revisionId !== to.revisionId && (to.ancestors[from.revision] !== from.revisionId ||
      from.ancestors.some((id, index) => to.ancestors[index] !== id))) {
    return { valid: false, diagnostics: [{
      severity: "error", code: "unrelated_revisions", message: "Choose a receiver snapshot on the target revision's history."
    }] };
  }
  const files: Partial<Record<DataFilename, { mode: "delta"; rows: RosterRow[] }>> = {};
  const interval = new Set(to.ancestors.slice(from.revision));
  const deletions = new Map((to.deletions ?? [])
    .filter(fact => interval.has(fact.sourceRevisionId))
    .map(fact => [fact.file + ":" + fact.sourcedId, fact]));
  for (const { file, sourcedId, after } of compareRosters(from.roster, to.roster).changes) {
    const removal = deletions.get(file + ":" + sourcedId);
    const row = after ?? removal?.row;
    const dateLastModified = after ? to.modifications?.[file]?.[sourcedId] : removal?.modifiedAt;
    if (!row || typeof dateLastModified !== "string" || !to.modifiedAt || dateLastModified > to.modifiedAt ||
        (from.modifiedAt && dateLastModified < from.modifiedAt)) return { valid: false, diagnostics: [{
      severity: "error", code: "missing_history", path: file,
      message: "Missing a modification timestamp or an explicit deletion for a changed record."
    }] };
    const part = files[file] ??= { mode: "delta", rows: [] };
    part.rows.push({ ...row, status: after ? "active" : "tobedeleted", dateLastModified });
  }
  const data = structuredClone({ manifest: to.roster.manifest, files }) as AuthoredFileSet;
  const receiver = createOneRoster({ version: "1.2", receiverSnapshot: from.roster });
  const checked = receiver.validate(data);
  if (!checked.valid) return { valid: false, diagnostics: checked.diagnostics };
  return { valid: true, data, diagnostics: [...start.diagnostics, ...end.diagnostics, ...checked.diagnostics] };
}
