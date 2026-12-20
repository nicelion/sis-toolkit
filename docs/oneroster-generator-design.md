# OneRoster generator API design

**Proposal for review.** [ADR 0005](adr/0005-centralize-synthetic-roster-generation.md) records the agreed boundaries. Names, signatures, defaults, and error codes below are proposed. The [package guide](../packages/oneroster-generator/docs/index.md) documents the current implementation.

A district created in the web harness should be reproducible in a TypeScript test or the CLI. Given the same starting records, settings, operations, dates, and pinned versions, each caller should get the same records, IDs, and diagnostics. The harness should never have to rewrite an email, invent a role ID, or calculate section counts.

## 1. Start with the caller

The common path is a single call. A caller that needs another revision starts a district instead. Both paths use the same baseline builder.

```ts
import { createOneRoster } from "@nicelion/oneroster";
import {
  createDistrict, generateOneRosterFileSet, type DistrictConfig, type Result
} from "@nicelion/oneroster-generator";

function unwrap<T>(result: Result<T>): T {
  if (!result.valid) throw new Error(JSON.stringify(result.diagnostics));
  return result.data;
}

const config = {
  seed: 42,
  district: { name: "Lake District", sourcedId: "001", abbreviation: "LD" },
  defaults: {
    counts: { students: 20, teachers: 2, parentsPerStudent: 0 },
    grades: ["09"],
    ids: { student: { kind: "sequence", prefix: "pupil-", width: 5 } },
    emails: { student: "{firstName}.{lastName}@{schoolAbbreviation}.example.org" }
  },
  schools: [
    { name: "East", sourcedId: "east", abbreviation: "east" },
    { name: "West", sourcedId: "west", abbreviation: "west",
      courses: [{ title: "Algebra I", subjects: ["Math"], sections: 2 }] }
  ]
} satisfies DistrictConfig;

const baseline = unwrap(generateOneRosterFileSet(config));
const csv = createOneRoster({ version: "1.2" });
const zip = csv.write(baseline, "zip");
if (!zip.valid) throw new Error(JSON.stringify(zip.diagnostics));
```

Use the same configuration for a transfer. This example intentionally leaves the student without a destination class until placement. The student's ID, username, and East email remain unchanged.

```ts
const district = unwrap(createDistrict(config));
const before = district.current;
const preview = unwrap(district.preview({
  effectiveDate: "2025-10-15",
  modifiedAt: "2025-10-15T14:00:00.000Z",
  operations: [{
    kind: "school-transfer",
    students: { ids: ["pupil-00001"] },
    from: "east", to: "west", classIds: []
  }]
}));

console.log(preview.summary["users.csv"], preview.changes);
const after = unwrap(district.commit(preview));
const delta = unwrap(district.deltaSince(before));
const receiver = createOneRoster({ version: "1.2", receiverSnapshot: before.roster });
const update = receiver.write(delta, "zip");
if (!update.valid) throw new Error(JSON.stringify(update.diagnostics));
```

The preview should show one user update, an ended East student role, a new West role, and the ended active East enrollments. No user is added or deleted. The same transfer from the same source must produce the same preview through the CLI and web UI.

## 2. Public surface

Export from `@nicelion/oneroster-generator`. Keep the package usable in a browser, Node, and a test runner. All operations below are synchronous and return `Result<T>` unless marked as a property. The generator accepts data in memory. Callers handle paths, clocks, persistence, and delivery.

| Call | Success payload | Use |
| --- | --- | --- |
| `resolveConfig(input)` | `ResolvedDistrictConfig` | Validate unknown JSON, resolve defaults and show the plan per school |
| `previewEmail(input)` | Rendered address | Use the same template rules as generation, with sample values |
| `generateOneRosterFileSet(config?, options?)` | `AuthoredFileSet` | One-off bulk or synthetic delta fixture |
| `generateBaseline(config)` | `Snapshot` | Pure baseline builder |
| `importBaseline(roster, settings)` | `Snapshot` | Establish a baseline from a parsed or authored bulk roster |
| `createDistrict(config)` | `District` | Start a stateful session at a generated baseline |
| `openDistrict(snapshot)` | `District` | Validate and resume a persisted snapshot or start an independent branch |
| `applyScenario(source, scenario)` | `Preview` | Pure transition with a proposed snapshot and change summary |
| `generateDelta(previous, current)` | `AuthoredFileSet` | Produce net changes along one revision history |
| `runSimulation(input)` | Steps, snapshots and assertion results | Replay a versioned JSON simulation |
| `createInvalidExport(validExport, violations)` | Test artifact and diagnostics | Exercise a receiver's error paths |

`District.current` is a read-only snapshot. `preview(input)` calls the pure transition. `commit(preview)` verifies the source revision and content, rechecks the proposal, and advances the session only on success. `apply(input)` combines both for callers without a review step. `deltaSince(snapshot)` delegates to `generateDelta`. No method writes to a database. The harness can use the pure functions directly inside its existing preview and save workflow.

Use the [CSV binding's public types](../packages/oneroster/src/public.ts) for rows and file sets. Return immutable snapshots and provide detached export values suitable for `createOneRoster(...).write`. Avoid a second public set of OneRoster row interfaces.

For example, an application can load a supplied ZIP and supplement its records without inventing a baseline from counts. Settings for an imported school are keyed by its existing ID. Imported records take precedence over creation defaults.

```ts
import { importBaseline, openDistrict, type GenerationSettings } from "@nicelion/oneroster-generator";

function resume(bytes: Uint8Array, settings: GenerationSettings) {
  const parsed = csv.parse(bytes);
  if (!parsed.valid) throw new Error(JSON.stringify(parsed.diagnostics));
  const source = unwrap(importBaseline(parsed.data, settings));
  return unwrap(openDistrict(source));
}
```

## 3. Configuration and individual records

A `DistrictConfig` contains a seed, district identity, calendar, defaults, and school plans. `GenerationSettings` is the reusable policy portion, including the seed, identity formats, templates, calendar, defaults, and per-school overrides keyed by sourced ID. A baseline resolves creation plans into these settings and actual records. Editing future defaults never reruns the creation plan. Keep settings JSON-serializable. Reject unknown keys and ambiguous combinations with paths to the conflicting fields. Expose the complete resolved settings, planned course and class counts, and school-specific template inputs before generating people.

- Resolve generator defaults, district defaults, school overrides, then individual values. Merge keyed settings per key. An explicit list replaces its inherited list. Omission inherits, zero stays zero, and an explicitly empty list stays empty where valid.
- Default to seed 42 and the current generator calendar and counts. An explicit school list gives the exact schools. A count is a shorthand for unnamed schools. Support one-off multi-district generation through `{ districts: DistrictConfig[] }` with a shared ID registry. A lifecycle session targets one district. Reject ambiguous multi-district imports until a district scope is specified.
- Model academic years with named terms and explicit date ranges. Derive the year from the end date unless explicitly supplied. Validate dates, ordering, term containment, class term references, and grade choices. A district can have multiple terms. Require an explicit term choice for a class when no single default is available.
- Each course groups its title, subjects, sections, and term choices. An explicit course list fixes the course count. With a class target of five and two courses, default allocation is three and two. Setting the second course to four yields seven classes. A blank title receives a deterministic fallback. Reject requested classes with no courses. The UI reads this plan directly.
- Include the existing per-school domain, role-based email templates, abbreviations, named organization IDs, publisher metadata, and grade bands. Keep UI labels, saved catalog IDs, and database keys out of the configuration.

Expose typed operation builders such as `createSchool`, `generateStudents`, `generateStaff`, `generateParents`, `createRole`, `createCourse`, `createClass`, `createEnrollment`, and `createSchoolYear`. Builders return serializable operation values. Apply one alone to generate just its records and required relationships, or compose several in a scenario. Bulk generation uses the same entity constructors. A caller never needs a temporary district to generate one person.

```ts
import { applyScenario, generateStudents } from "@nicelion/oneroster-generator";

const arrivals = unwrap(applyScenario(after, {
  effectiveDate: "2025-10-16",
  modifiedAt: "2025-10-16T12:00:00.000Z",
  operations: [generateStudents({
    school: "west", grade: "09", count: 5,
    overrides: [{ index: 0, givenName: "Alex", familyName: "Rivera", sourcedId: "test-001" }]
  })]
}));
```

The override applies to the first of five students. Generate missing values, create a dated role at West, and enroll only in requested classes. Return created IDs by operation in the preview. Reject conflicting references, out-of-range indexes and duplicate overrides. Caller-supplied values must survive validation unchanged or produce a diagnostic.

## 4. Identity and reproducibility

Use a local seeded random source per operation. Never share mutable Faker state between sessions. Derive random streams from stable inputs including seed, source revision, operation position, entity kind and ordinal. Define the derivation and test vectors before release. An identical retry consumes no extra IDs. File filtering happens after allocation.

- Support sequence rules with optional prefix, start and padding, deterministic UUIDs, and templates such as `{districtAbbreviation}-{year}-{sequence}`. Preserve familiar prefixed defaults. Use a common reservation set for all generated user roles because they share `users.csv`. Check explicit and generated IDs against existing and retired IDs in the same identity space.
- Persist allocation history with each snapshot. Never recycle a deleted ID on that lineage. Independent branches inherit the same history and may allocate the same next ID. Do not merge branches or compare them as successive exports. Imported CSVs cannot reveal IDs removed before import. Accept caller-supplied historical reservations. Without them, reserve every observed ID, mark the history as starting at import, and return an `incomplete_id_history` warning. Never claim uniqueness before that point.
- Share normalization and token expansion between the preview and generator. Support first name, last name, district and school abbreviations, role, and sourced ID. Report unknown and missing tokens separately. Choose the role from the primary assignment and use one mapping for administrators.
- For generated usernames and emails, check existing users and the current batch in deterministic order. Default to numeric suffixes before the email domain or at the end of the username. Offer `reject` and `allow` policies. Never suffix an explicit override silently. Importing a roster preserves existing values.
- A transfer, grade change, rename, or settings edit preserves existing identities. Explicit changes to usernames and emails are separate operations. A sourced ID replacement requires an explicit operation, a complete reference update, retirement of the old ID, and declared receiver expectations.

## 5. Snapshots and scenarios

A snapshot carries the complete bulk `roster`, effective settings, identity reservations, revision ID and parent ID, and the facts needed for delta generation. Use a stable revision identity derived from canonical inputs and results. A database sequence number alone cannot distinguish branches. Carry the ordered ancestor revision IDs, last modification timestamp per changed record, and explicit deletions with their final rows and timestamps. For a delta, require the source revision to equal the target or appear in its ancestor list. Reject missing history. A child revision includes the parent ID in its digest. Never infer ancestry from matching district names.

Accept a successful `ParsedFileSet` or an `AuthoredFileSet` after full bulk validation. Require district context and all references needed by the requested operation. Reject manifest-only, standalone delta, and mixed-mode baselines. Preserve additional supported files and metadata even though this pass generates only seven files. Retain publisher fields and let the writer regenerate manifest declarations. A lossy import cannot restore discarded columns.

Each scenario has an effective date, explicit UTC modification timestamp, and ordered operations. Use inclusive start and exclusive end dates. Reject invalid date ranges and operations earlier than the source scenario. A settings change creates a revision even if no roster rows change.

| Operation family | Behavior |
| --- | --- |
| Creation and arrivals | Create schools, people, roles, courses, sections and dated enrollments against the working snapshot |
| Transfers and placements | End active assignments, preserve the user, validate destination school and term eligibility |
| Staff roles and access | End or continue teaching assignments explicitly, support access-only changes |
| Progression and departures | Advance grades, require explicit graduation, disable departing users and end assignments |
| Calendar and schedule | Create years and terms, copy courses and classes with explicit term mappings and fresh IDs |
| Identity and settings | Apply explicit identity edits or update future generation settings |
| Deletion | Remove dependent rows, repair optional references, record every removal and preview the complete impact |

Temporary references bind to one earlier creation in the same scenario. Reject missing, forward, repeated, and wrong-kind references. Persist actual IDs alongside the submitted operations.

```json
[
  { "kind": "create-school", "ref": "newWest", "name": "West Annex" },
  { "kind": "arrival", "group": "student", "school": { "ref": "newWest" }, "grade": "09", "count": 5 }
]
```

Select people by explicit IDs or criteria such as school, active role, and grade. For a seeded sample, order eligible IDs deterministically before sampling without replacement. Fail if the requested count exceeds eligibility. Save the resolved IDs and verify them on replay.

Apply to a private working copy in declared order. Check conflicts and validate the complete resulting roster before returning success. A failure leaves the source, settings and allocation history untouched. If a deletion affects a relationship the generator cannot safely repair, reject the entire operation and identify the affected file. Never silently drop an additional file.

For a transfer back to a former school, retain the ended role and its dates. When a new primary role is needed, demote the historical primary for that user and organization to secondary. Include the update in the preview. The [binding](../packages/oneroster/src/binding/identity.ts) checks primary-role uniqueness even for ended roles.

## 6. Previews, deltas and testing

The `Preview` returned by `applyScenario` contains the source revision, proposed snapshot, resolved operations, generated IDs, and changes keyed by filename and sourced ID. Each change carries the before row, after row, or both. Summaries count added, updated, removed and unchanged records per file. Compare normalized record values independently of object key order. Keep list ordering where meaningful.

| Net change from ancestor to descendant | Delta behavior |
| --- | --- |
| Added or changed | Emit current row as `active` |
| Role or enrollment ended | Emit updated row as `active` with its end date |
| Explicit deletion, including cascades | Emit the last complete row with `tobedeleted` |
| Unchanged, reverted, or added then removed within the interval | Omit |
| Missing without recorded deletion | Reject the comparison |
| No changes | Return an empty files map for a manifest-only exchange |

Use the last relevant operation's modification timestamp per row. Check both the complete current bulk roster and the delta against the preceding receiver snapshot. Reject unrelated revisions. A filtered bulk omission test derives a separate valid package and never writes deletion history. See [ADR 0003](adr/0003-isolate-bulk-omission-tests.md).

For one-off synthetic deltas, use `{ mode: "delta", files: ["users.csv"], modifiedAt: "2025-10-15T14:00:00.000Z" }` as the second argument to `generateOneRosterFileSet`. Mark every selected row active. Preserve standalone reference warnings. Reject incomplete bulk selections that break references.

For deliberate failures, first write and check a valid export. Pass a copy to `createInvalidExport` with named violations and precise targets, for example a missing class reference on a specified enrollment. Modify the serialized CSVs, update the ZIP if requested, and recheck the result under the intended receiver context. Return the bytes or named CSVs, requested violations, expected diagnostics, actual diagnostics and whether they match. Report a failed fixture setup if a requested violation could not be introduced. Keep these artifacts outside ordinary snapshot and export history. Store them separately with their source revision for repeat delivery.

## 7. Failure contract and simulation files

```ts
type Result<T> =
  | { valid: true; data: T; diagnostics: readonly Issue[] }
  | { valid: false; diagnostics: readonly Issue[] };
```

An issue has severity, stable code and message. Include a configuration path, operation index, entity reference, or original CSV diagnostic where applicable. Examples include `unknown_template_variable`, `id_reserved`, `invalid_term`, `stale_preview`, and `unrelated_revisions`. Collect independent input errors where safe. Never include raw roster values in messages by default. Warnings remain visible on success. A failed operation has no partial result.

A portable simulation contains a schema version, pinned execution versions, a generated baseline recipe or a saved starting snapshot, and ordered steps. The example is a template. Replace the version placeholders with exact versions from the executing packages when exporting.

```json
{
  "schemaVersion": 1,
  "versions": { "generator": "<exact version>", "csvBinding": "<exact version>", "faker": "<exact version>" },
  "start": {
    "kind": "generate",
    "config": {
      "seed": 42,
      "district": { "name": "Lake District" },
      "schools": [{ "name": "East", "sourcedId": "east" }]
    }
  },
  "steps": [{
    "effectiveDate": "2025-10-15",
    "modifiedAt": "2025-10-15T14:00:00.000Z",
    "operations": [
      { "kind": "arrival", "group": "student", "school": "east", "grade": "09", "count": 2 }
    ],
    "expect": { "users.csv": { "added": 2 }, "roles.csv": { "added": 2 } }
  }]
}
```

Validate the document and version compatibility before replay. Generated recipes pin all output-affecting dependencies, including the CSV binding. Snapshot starts carry actual records, settings and allocation history. Save resolved selections and settings changes with executed steps. Compare only asserted counts or fields. Report mismatches separately from validation errors and observed receiver results. CI fails on either invalid execution or unmet expectations. For byte-identical retries, retrieve the saved ZIP. Replaying a recipe guarantees record equivalence under pinned versions.

## 8. Implementation and migration

Keep one public package. Internally separate configuration resolution, identity allocation, entity construction, scenario execution, change calculation, simulations, and invalid fixtures. Each supported entity declares how to construct it, identify it, and maintain its relationships. Use the binding's filename types at the boundary. Adding a future file should not require a new snapshot format.

| Order | Deliverable | Acceptance check |
| --- | --- | --- |
| 1 | Define configuration, diagnostics and baseline builders. Move template and course planning out of the web app. | Same input in TypeScript, CLI and web yields the same seven file contents. Previewed emails and section totals match generation. |
| 2 | Add snapshots, imports, identity history and individual generation. | Resume a named district, add a student with inherited settings, preserve old IDs and additional imported files. |
| 3 | Move scenario rules behind the pure transition and district API. | Replay existing harness scenario tests, including conflicting operations, rollback, rollover, branches and stale previews. |
| 4 | Implement delta, omission and invalid artifact paths. | Apply a delta to its starting records and compare with the current roster. Verify exact deletion counts, expected failures and unchanged source snapshots. |
| 5 | Add portable simulations and integrate both consumers in one breaking release. | Export a web scenario, run it through the CLI and TypeScript, compare resolved IDs, records and assertions, and reopen a migrated district. |

The CLI maps flags and JSON into the shared configuration, writes through the CSV binding, and exposes simulation replay with machine-readable diagnostics. The harness owns form parsing and display, SQLite transactions, preview authorization, saved bytes, delivery and observations. Replace its temporary district for arrivals and every post-generation rewrite with generator calls.

Migrate saved profiles and seven-array snapshots transactionally. Keep the original database recoverable. Map school IDs explicitly, preserve historical row values and ZIP bytes, and reconstruct reservations from all available revisions. Flag unknown historical settings rather than claiming today's settings applied in the past. Verify counts, IDs, and references before switching over. Never regenerate a saved baseline as a migration shortcut.

Retain the existing 20 round-trip cases across bulk, synthetic delta, CSV and ZIP. Add tests for interleaved seeds, ID exhaustion and collisions, template errors, overrides, empty schools, imported metadata, partial deltas, manifest-only results, deterministic selectors, invalid fixtures and simulation version mismatches. Check published ESM, CommonJS, browser usage and declarations. Run `pnpm check` at the workspace root for implementation changes.
