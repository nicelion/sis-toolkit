import { workerData, parentPort } from "node:worker_threads";
import type { AuthoredFileSet, DataFilename } from "@nicelion/oneroster";
import type { WorkerMessage } from "./background.js";
import type { RosterRow } from "./changes.js";
import { canonicalJson } from "./canonical.js";
import { previewGeneration } from "./plan.js";
import { buildBaseline } from "./snapshot.js";

const { input, batchSize, gate } = workerData;
const send = (message: WorkerMessage) => parentPort!.postMessage(message);
const offsets = new Map<DataFilename, number>();

function flush(file: DataFilename, rows: readonly RosterRow[]) {
  let offset = offsets.get(file) ?? 0;
  while (offset < rows.length) {
    const end = Math.min(rows.length, offset + batchSize);
    Atomics.store(gate, 0, 0);
    send({ batch: { file, rows: JSON.parse(canonicalJson(rows.slice(offset, end))) } });
    // Only this worker blocks while the caller stages one batch.
    Atomics.wait(gate, 0, 0);
    offset = end;
  }
  offsets.set(file, offset);
}

function flushAll(files: AuthoredFileSet["files"]) {
  for (const [file, part] of Object.entries(files)) flush(file as DataFilename, part.rows);
}

send({ phase: "planning" });
const plan = previewGeneration(input);
if (plan.valid) send({ phase: "materializing" });
let pending: AuthoredFileSet["files"] = {};
const result = plan.valid ? buildBaseline(plan.data, {
  ready(files) {
    pending = files;
    flushAll(files);
  },
  sectionRows(file, rows) {
    if (rows.length % batchSize === 0) flush(file, rows);
  },
  validate() {
    flushAll(pending);
    send({ phase: "validating" });
  }
}) : plan;
if (!result.valid) send({ result });
else {
  const { roster, ...metadata } = result.data;
  send({ result: { ...result, data: { ...metadata, manifest: roster.manifest } } });
}
