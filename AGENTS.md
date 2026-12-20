# SIS Toolkit

The library lives in `packages/oneroster` and the CLI in `packages/oneroster-cli`. Preserve their public behavior when building the local test harness in `apps/web`. Use the [`@nicelion/oneroster` exports](packages/oneroster/src/index.ts) for parsing, validation, and packaging. Use [`@nicelion/oneroster-generator`](packages/oneroster-generator/src/index.ts) for synthetic roster generation. Run `pnpm check` from the workspace root to verify library or CLI changes.

## Local ingestion test harness

Build a local web app that simulates a district publishing synthetic rosters to a separate receiving application. The workflow is to reopen a saved district, browse its roster, apply a dated change, inspect the resulting export, and send it to a test SFTP destination. Treat the milestones below as guidance for future implementation tasks.

### Architecture and data rules

- Run a Node backend on `127.0.0.1` for single-user access. Serve the web UI from that backend and persist district profiles, roster snapshots, and run history in a local SQLite database. Keep app dependencies and local state outside the published library. Run the app directly on the host. Docker is optional for a disposable SFTP inbox when the receiving application needs one.
- Generate the baseline from a seed and save the actual records alongside the profile. The current generator uses ordinal IDs and a fixed timestamp in delta mode. Use it to create the baseline, then apply changes to persisted records. Preserve each existing entity's `sourcedId` across renames, enrollment changes, and school-year rollover. Support ID formats and explicit overrides during setup. Treat a later ID change as an explicit test scenario with defined reference updates and expected importer behavior.
- Model changes as dated operations such as enrolling a student, moving a student between schools, or starting a school year. Pass the effective date and modification timestamp explicitly so scenarios are repeatable. Commit each scenario and its resulting snapshot together. Keep scenario logic callable without the UI or SFTP.
- Export a complete snapshot for bulk. Build a delta from a known preceding snapshot, with timestamped `active` rows for additions and updates and `tobedeleted` rows for explicit removals. Test ending a role or enrollment using its effective date as a distinct operation. Validate the resulting full roster as well as the export, since the validator allows references outside a standalone delta. Use the [OneRoster CSV binding](https://www.imsglobal.org/spec/oneroster/v1p2/bind/csv/) for exchange semantics.
- Keep export creation, SFTP delivery, and importer results as separate steps. Save the ZIP and its source revisions so retries can send identical bytes. Verify the SFTP host key. Save connection settings and credential references in the profile. Resolve secrets at upload time through an SSH agent, local key reference, OS keychain, or password prompt. Use synthetic roster data and a test destination.

### Implementation milestones

1. **Save, browse, and export a district.** Provide a profile editor for district and school names, roster sizes, `sourcedId` settings, and email templates. Generate a baseline and expose searchable schools, users, and enrollments. Done when a named two-school district reopens after restart with the same records and IDs, and its downloaded ZIP passes the library's parser and validator.
2. **Publish a bulk baseline.** Confirm how the receiver picks up files, which export modes it accepts, and which folder and filename conventions it expects. Save host, port, username, remote path, and delivery conventions with the district. Support SSH key and username/password authentication. Done when the receiver ingests the baseline from the configured inbox and a failed upload can be retried from the saved ZIP.
3. **Replay a midyear transfer.** Move one student between schools and show the affected user, roles, and enrollments before export. Send the delta, or a new bulk snapshot for a bulk-only receiver. Done when the receiver shows one student with the original ID, the old enrollment has ended, and the new one is active. Resend the same ZIP and verify the outcome stays the same. Record expected and observed importer results separately from upload status.
4. **Expand the scenario suite.** Add new users and enrollments, midyear and end-of-year departures, and school-year rollover. Cover partial deltas, duplicate delivery, and deliberately invalid packages such as missing references. Give each scenario a fixed baseline, dated steps, and observable importer expectations. Automate assertions when the receiver exposes import results or roster state.

## Agent skills

### Issue tracker

Track issues and specs in GitHub Issues for `nicelion/oneroster-ts`. See `docs/agents/issue-tracker.md` for ticket operations.

### Triage labels

Use the five default triage labels. See `docs/agents/triage-labels.md` when assigning a triage state.

### Domain docs

Use the single-context layout. See `docs/agents/domain.md` before exploring the codebase or proposing a change to domain terminology or architecture.
