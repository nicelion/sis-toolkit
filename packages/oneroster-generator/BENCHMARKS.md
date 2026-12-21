# Reference schools and measured capacity

Run `pnpm install --frozen-lockfile` and `pnpm check` at the repository root. The latter builds the packages, checks the public library and CLI, runs the generator tests and exercises cancellation and incremental output through the built package in [batches.mjs](checks/batches.mjs).

## Reproduce a reviewed district

From `packages/oneroster-generator`, save a versioned recipe for the 500-student fixture and replay it with the local CLI.

```sh
node --input-type=module <<'JS'
import { writeFileSync } from "node:fs";
import { previewGeneration, createGenerationRecipe } from "@nicelion/oneroster-generator";
import { workload } from "./checks/workload.mjs";

const plan = previewGeneration(workload(500, "periods"));
if (!plan.valid) throw Error(JSON.stringify(plan.diagnostics));
console.log(plan.data.counts);
const recipe = createGenerationRecipe(plan.data);
if (!recipe.valid) throw Error(JSON.stringify(recipe.diagnostics));
writeFileSync("recipe.json", JSON.stringify(recipe.data));
JS
node ../oneroster-cli/dist/cli.js generate --recipe recipe.json --out bulk.zip
node ../oneroster-cli/dist/cli.js validate bulk.zip
```

Expect 40 sections, 500 students, 40 teachers and 1,040 enrollments, including teaching assignments. Keep the original snapshot and ZIP for historical retrieval. Replay checks versions and plan identity.

## Acceptance examples

[The shared checks](tests/review-district.ts) use a fixed seed and calendar, compare the reviewed plan with direct generation, reopen the snapshot and compare every parsed bulk file with its validated original.

- [Elementary](tests/staffing.test.ts) keeps 100 students in four cohorts with six teachers and 600 instructional enrollments. [Exchange profiles](tests/exchange.test.ts) include four extra homerooms for 700 enrollments.
- [Middle](tests/course-grouping.test.ts) regroups four Math sections of 25 into five Science sections of 20.
- [High](tests/requirements.test.ts) places 200 ninth graders in Algebra or Geometry and English I. Ten sophomores, six juniors and four seniors take the remaining English seats.
- [Sharing](tests/sharing.test.ts) gives one specialist two school roles on separate teaching days and reserves a visitor's seat without increasing headcount.
- [Capacity](tests/capacity.test.ts) reports five missing Biology seats and possible policies at preview and generation.
- [Plan parity](tests/plan.test.ts) includes the original student-driven Cedar example, individual memberships, locks and rerolls. [Recipe replay](tests/recipe.test.ts) verifies reproducibility. [Search](tests/search.test.ts) distinguishes incomplete checks, exhausted search and contradictory assignments.

## Measure a single run per size and scheduling level

Run in the same package directory. Each process starts fresh.

```sh
for level in roster-only periods master; do
  for size in 500 3000 5000 25000 100000; do
    node --max-old-space-size=12288 checks/benchmark.mjs "$size" "$level" || exit 1
  done
done
```

[The capacity fixture](checks/workload.mjs) uses seed 42 and one district with 500 seventh graders per school. Each school has 40 teachers, no admins or families, and two subjects with 20 sections of exactly 25 each. Math and Science have separate fixed periods. The [benchmark](checks/benchmark.mjs) checks role and enrollment totals. At 100,000 students it verified 108,000 roles and 208,000 enrollments.

Apple M4 Pro, Node 26.4.0, generator at `cd6733d`. Baseline includes planning, generation, validation and snapshot sealing. Validate is an additional full binding validation. ZIP includes the writer's own validation and compression. Timings exclude setup and disk I/O. RSS is the cumulative process high-water mark through each stage in order, rounded to MiB.

| Detail | Students | Baseline ms | Validate ms | ZIP ms | Peak RSS MiB by stage | ZIP bytes |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| roster-only | 500 | 42 | 9 | 21 | 144 / 149 / 170 | 27378 |
| roster-only | 3000 | 136 | 43 | 79 | 202 / 220 / 247 | 153680 |
| roster-only | 5000 | 192 | 68 | 130 | 220 / 253 / 285 | 254135 |
| roster-only | 25000 | 775 | 314 | 634 | 377 / 516 / 560 | 1265130 |
| roster-only | 100000 | 3077 | 1396 | 2566 | 944 / 1362 / 1462 | 5058455 |
| periods | 500 | 46 | 10 | 20 | 140 / 144 / 160 | 27382 |
| periods | 3000 | 136 | 42 | 80 | 202 / 221 / 248 | 153683 |
| periods | 5000 | 206 | 69 | 130 | 220 / 253 / 280 | 254137 |
| periods | 25000 | 855 | 371 | 671 | 387 / 537 / 590 | 1265058 |
| periods | 100000 | 3374 | 1418 | 2613 | 932 / 1386 / 1496 | 5058458 |
| master | 500 | 54 | 9 | 22 | 138 / 141 / 160 | 27382 |
| master | 3000 | 144 | 41 | 79 | 204 / 221 / 249 | 153683 |
| master | 5000 | 209 | 68 | 130 | 223 / 251 / 291 | 254137 |
| master | 25000 | 840 | 320 | 645 | 389 / 525 / 558 | 1265058 |
| master | 100000 | 3385 | 1415 | 2436 | 958 / 1457 / 1533 | 5058458 |

All three levels completed through 100,000 students for this workload. Roster-only skips timing constraints. Periods and master had no competing period choices, travel or repairs. Complex schedules can exhaust the search budget even at small sizes. Families, more subjects, worker transfer, persistence and ZIP parsing can all increase memory or latency.

The 500,000-student stress fixture is opt-in and unmeasured here. It creates 1,000 schools and 1,040,000 enrollments. Run separately on a host with ample memory using `node --max-old-space-size=12288 checks/benchmark.mjs 500000 roster-only`. The heap setting excludes native buffers. The in-memory baseline and ZIP writer retain complete datasets and can exhaust memory.
