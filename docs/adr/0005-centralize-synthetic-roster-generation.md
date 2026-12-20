# Centralize synthetic roster generation

The web harness rewrites generated emails and assigns different IDs and emails to midyear arrivals, so the same district follows different conventions depending on when a student joins. Give `@nicelion/oneroster-generator` ownership of baseline generation, dated roster scenarios, and the rules for all current and future synthetic fields through one configuration shared by the web harness, CLI, and TypeScript callers. Callers supply settings, seeds, dates, and any preceding snapshot so the generator can preserve existing identities and apply district conventions to new records without depending on a UI or storage.

The harness owns editing, visualization, persistence, and delivery. `@nicelion/oneroster` owns CSV parsing, validation, and writing.

## Scope and compatibility

This pass generates the seven existing Rostering files for academic sessions, organizations, users, roles, courses, classes, and enrollments. Keep the shared configuration, identity, scenario, and change tracking APIs extensible to other OneRoster files. Defer generation of demographics, Resources, Gradebook, and other additional records.

The generator is early in development and its consumers are under our control. Prefer a clear, reliable API over compatibility with existing generator signatures and configuration shapes. Update the CLI and harness together, migrate saved profiles, and preserve existing snapshots, IDs, and export bytes. Keep the public CSV binding unchanged.

## Generation and identity

- Support one-off file set generation, individual entity generation, and a stateful district API backed by pure operations that produce immutable snapshots.
- Resolve settings from generator defaults through district and school settings to individual record overrides. Expose the resolved settings for inspection. Generate missing fields and validate explicit values without silently rewriting them.
- Accept a complete validated bulk roster with explicit settings as a starting point. Preserve additional supplied files and metadata. A standalone delta cannot establish the baseline.
- Retain the effective settings with each revision. Later edits affect future generation and leave previous snapshots reproducible.
- Preserve existing IDs, usernames, and email addresses through transfers and other changes unless a scenario explicitly changes them.
- Allocate IDs deterministically by entity type. Keep the existing prefixed format as the default and support sequential numbers, padding, UUIDs, and custom templates.
- Carry ID allocation history forward so removing a record never makes its ID available for reuse.
- Resolve username and email collisions with deterministic numeric suffixes by default. Callers can instead reject collisions or allow duplicates for importer tests.

## Scenarios and exports

- Allow independent branches from any saved snapshot. The harness can initially present a linear history.
- Apply each scenario atomically. Return structured diagnostics on failure and leave the source snapshot unchanged.
- Let operations refer to entities created earlier in the same scenario using temporary names. Resolve those names to actual IDs before saving the snapshot.
- Support explicit IDs and deterministic group selection. Record the resolved IDs for audit and replay.
- On explicit deletion, remove dependent records, repair remaining references, and show the entire impact in the preview.
- Calculate delta exports from snapshots and explicit removals. Record deletions in the district history, retain disabled users on departure, and keep bulk omissions local to one export. Keep the existing synthetic delta option for fixtures.
- Use the same change calculation for scenario previews, expected outcomes, and delta exports. Expose the proposed snapshot, diagnostics, before-and-after records, and per-file counts of additions, updates, deletions, and unchanged rows. Record observed receiver results separately.
- Use a separate testing API to introduce requested violations into a copy of a valid export and report expected diagnostics. Preserve the original export, source snapshot, and normal writer validation.

## Reproducibility

- Make roster simulations portable across the web harness, CLI, and TypeScript callers through versioned JSON containing settings, seeds, dated operations, expected outcomes, and any required starting snapshot.
- Pin generator and dependency versions for recipe-based replay. For exact historical retrieval across upgrades, retain the actual snapshots, allocation history, and export bytes as described in [ADR 0001](0001-persist-roster-snapshots-and-exports.md).
