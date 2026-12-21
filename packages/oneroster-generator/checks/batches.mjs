import assert from "node:assert/strict";
import * as api from "@nicelion/oneroster-generator";

const input = {
  seed: 42, calendar: { startDate: "2025-08-01", endDate: "2026-06-30" },
  scheduling: { level: "roster-only" },
  families: { mode: "realistic", metadata: { ids: true, relationships: true } },
  schools: [10, 20].map(settingsId => ({
    settingsId, grades: ["07","08"], counts: { students: 3, teachers: 1 },
    courses: [{ settingsId: 5, title: "Music", sections: 1 }]
  })),
  sharedTeachers: [{ home: { schoolSettingsId: 10, index: 0 }, hosts: [{ schoolSettingsId: 20, index: 0 }], scope: "district" }],
  visitingStudents: [{ schoolSettingsId: 10, index: 1, hostSchoolSettingsId: 20,
    enrollments: [{ courseSettingsId: 5, sectionIndex: 0 }] }]
};
const baseline = api.generateBaseline(input);
assert.ok(baseline.valid);
assert.deepEqual(await api.generateBaselineAsync(input), baseline);
for (const batchSize of [1, 7, 500]) {
  const files = {};
  let writing = false;
  const result = await api.generateBaselineAsync(input, {
    batchSize,
    async onBatch({ file, rows }) {
      assert.equal(writing, false);
      writing = true;
      await new Promise(resolve => setImmediate(resolve));
      assert.ok(rows.length && rows.length <= batchSize);
      (files[file] ??= { mode: "bulk", rows: [] }).rows.push(...rows);
      writing = false;
    }
  });
  assert.ok(result.valid && !writing);
  const { manifest, ...metadata } = result.data;
  assert.deepEqual({ ...metadata, roster: { manifest, files } }, baseline.data);
}

for (const phase of ["planning", "materializing", "validating"]) {
  const controller = new AbortController();
  let count = 0;
  await assert.rejects(api.generateBaselineAsync(input, {
    batchSize: 2,
    signal: controller.signal,
    onProgress(progress) {
      if (progress.phase === phase && (phase !== "materializing" || progress.rows > 0))
        controller.abort();
    },
    onBatch() { count++; }
  }), { name: "AbortError" });
  if (phase === "planning") assert.equal(count, 0);
  if (phase === "materializing") assert.equal(count, 1);
}

const { createHash } = await import("node:crypto");
const large = api.generateBaseline({
  seed: 9, scheduling: { level: "roster-only" }, families: { mode: "none" },
  schools: [{ counts: { students: 1200, teachers: 50 }, courses: [{ title: "Science", sections: 50 }] }]
});
assert.ok(large.valid);
const { revisionId, ...state } = large.data;
const canonical = JSON.stringify(state, (_, v) => !v || typeof v !== "object" || Array.isArray(v)
  ? v : Object.fromEntries(Object.keys(v).sort().map(key => [key, v[key]])));
assert.equal(revisionId, createHash("sha256").update(canonical).digest("hex"));

await assert.rejects(api.generateBaselineAsync(input, {
  onBatch() { throw new Error("staging failed"); }
}), /staging failed/);
await assert.rejects(api.generateBaselineAsync(input, { batchSize: 0 }), RangeError);
const { createRequire } = await import("node:module");
const cjs = createRequire(import.meta.url)("@nicelion/oneroster-generator");
assert.deepEqual(await cjs.generateBaselineAsync(input), baseline);
