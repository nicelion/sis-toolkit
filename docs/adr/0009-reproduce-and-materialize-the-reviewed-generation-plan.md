# Reproduce and materialize the reviewed generation plan

Reordering schools can change seeded assignments, and configuration previews can omit scheduling checks that run during generation. Give configuration entities stable identities independent of display order and exported IDs, and derive separate random streams by identity and concern so users can reroll one choice while preserving unrelated decisions. The generator resolves and validates a district plan that both preview and baseline creation use.

## Consequences

- Keep planning stages independently testable. Allow the scheduler to repair earlier choices within deterministic work limits while respecting locked assignments. Report search exhaustion separately from a proven contradiction.
- Record the versions, seeds, settings, overrides and locks in a portable recipe. Retain committed snapshots and export bytes as specified in [ADR 0001](0001-persist-roster-snapshots-and-exports.md).
- Resolve shared dependencies before emitting records in batches. Support progress and cancellation for both in-memory and incremental generation. The harness commits a complete validated baseline atomically.
