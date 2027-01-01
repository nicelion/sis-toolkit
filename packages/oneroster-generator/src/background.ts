import type { DataFilename } from "@nicelion/oneroster";
import type { DistrictConfig, Result } from "./config.js";
import type { RosterRow } from "./changes.js";
import type { Snapshot } from "./snapshot.js";
import { freeze } from "./canonical.js";

/** Provisional bulk rows in file order, awaiting complete district validation. */
export interface BaselineBatch {
  /** Destination CSV filename. */
  file: DataFilename;
  /** Contiguous bulk records for this file. */
  rows: RosterRow[];
}

/** Validated revision information accompanying staged bulk rows. */
export type BaselineMetadata = Omit<Snapshot, "roster"> & {
  /** Publisher fields from the validated bulk roster. */
  manifest: Snapshot["roster"]["manifest"];
};

/** Number of records staged so far across all files. */
export interface BaselineProgress {
  /** Current generation phase. */
  phase: "planning" | "materializing" | "validating";
  /** Total records staged across all files. */
  rows: number;
}

/** Controls for background generation. */
export interface BaselineOptions {
  /** Cancellation rejects the promise with the abort reason. */
  signal?: AbortSignal;
  /** Called when the phase changes and after every batch. */
  onProgress?(progress: BaselineProgress): void;
  /** Maximum records per batch. Defaults to 1,000. */
  batchSize?: number;
}

export interface BatchOptions extends BaselineOptions {
  /** Stage these rows until the returned result is valid. Awaited before continuing. */
  onBatch(batch: BaselineBatch): void | Promise<void>;
}

export type WorkerMessage = { phase: BaselineProgress["phase"] } | { batch: BaselineBatch } | { result: Result<BaselineMetadata> };

/** Generate a validated baseline on a dedicated Node worker. */
export function generateBaselineAsync(input: DistrictConfig, options: BatchOptions): Promise<Result<BaselineMetadata>>;
/** Collect the same records in an immutable snapshot in memory. */
export function generateBaselineAsync(input?: DistrictConfig, options?: BaselineOptions): Promise<Result<Snapshot>>;
export async function generateBaselineAsync(input: DistrictConfig = {}, options: BaselineOptions | BatchOptions = {}) {
  const { batchSize = 1000 } = options;
  if (!Number.isSafeInteger(batchSize) || batchSize < 1) throw new RangeError("Expected a positive integer batchSize.");
  const { Worker } = await import("node:worker_threads");
  const { signal, onProgress } = options;
  signal?.throwIfAborted();
  const entry = new URL("./baseline-worker.js", import.meta.url);
  const gate = new Int32Array(new SharedArrayBuffer(4));
  const worker = new Worker(entry, { workerData: { input, batchSize, gate } });
  const files: Snapshot["roster"]["files"] = {};
  let rowsStaged = 0;
  let abort: () => void;
  try {
    return await new Promise<Result<Snapshot | BaselineMetadata>>((resolve, reject) => {
      abort = () => reject(signal!.reason);
      signal?.addEventListener("abort", abort, { once: true });
      worker.on("message", async (message: WorkerMessage) => {
        try {
          signal?.throwIfAborted();
          if ("phase" in message) {
            /** Called when the phase changes and after every batch. */
  onProgress?.({ phase: message.phase, rows: rowsStaged });
            return;
          }
          if ("result" in message) {
            const { result } = message;
            if (!result.valid || "onBatch" in options) return resolve(freeze(result));
            const { manifest, ...metadata } = result.data;
            return resolve(freeze({ ...result, data: { ...metadata, roster: { manifest, files } } }));
          }
          if ("onBatch" in options) await options.onBatch(message.batch);
          else {
            const { file, rows } = message.batch;
            const part = files[file] ??= { mode: "bulk", rows: [] };
            for (const row of rows) (part.rows as RosterRow[]).push(row);
          }
          signal?.throwIfAborted();
          rowsStaged += message.batch.rows.length;
          /** Called when the phase changes and after every batch. */
  onProgress?.({ phase: "materializing", rows: rowsStaged });
          signal?.throwIfAborted();
          Atomics.store(gate, 0, 1);
          Atomics.notify(gate, 0);
        } catch (error) {
          reject(error);
        }
      });
      worker.once("error", reject);
      worker.once("exit", () => reject(new Error("Worker exited before completing generation.")));
    });
  } finally {
    signal?.removeEventListener("abort", abort!);
    await worker.terminate();
  }
}
