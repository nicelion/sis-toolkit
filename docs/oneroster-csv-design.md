# OneRoster CSV library design

This document records the agreed design for `@nicelion/oneroster`. The public package documentation describes the API available today.

## Conformance target

Support reading and writing all 21 data files and `manifest.csv` in the OneRoster CSV Binding 1.2.1. This includes Rostering, Resources, and Gradebook, in bulk and delta modes, with the extensions permitted by the binding. The manifest contains `manifest.version = 1.0` and `oneroster.version = 1.2`. [CSV Binding 1.2.1](https://www.imsglobal.org/spec/oneroster/v1p2/bind/csv/)

## Integration configuration

Expose a configured entry point such as `createOneRoster({ version: "1.2", requiredFiles: [...] })`. The selected version controls the binding rules. The first supported version is `"1.2"`. An integration can require additional files without changing those rules or skipping validation of other supplied files. A manifest-only exchange can satisfy the binding and fail an integration's required-file policy.

## Inputs and outputs

Accept ZIP bytes and collections of named CSV files in Node and the browser. Provide filesystem path and extracted-directory conveniences in Node. Apply the same file, manifest, row, and relationship rules to either input. Match the manifest to the supplied filenames in both directions and check the declaration for every standard data file.

Use the same filename-keyed structure for parsed and authored files. For example, `files["users.csv"]` contains the file's `mode` and its typed `rows`. The keys are the filenames supplied in the set. Parsed results also carry a typed manifest with the original declarations, so a caller can compare the declared mode with the effective mode on the file. Preserve the fields, optional values, and permitted metadata defined by the binding. Keep user roles in `roles.csv`.

Parsed records use numbers for numeric fields, booleans for fields whose vocabulary contains only `true` and `false`, and branded strings for identifiers, dates, and timestamps. Brand sourced IDs by the kind of record they identify. A reference such as `userSourcedId` shares the same brand as the `sourcedId` on a user row. Accept ordinary strings in authored records and apply brands after runtime validation. Preserve values such as `00123` as strings when the binding treats them as identifiers. Represent blank optional scalars as `undefined` and blank lists as empty arrays. Decode compound list items such as `{LDAP:123}` into structured objects.

## Public operations

- `parse` validates an upload and returns the typed file set on success.
- `validate` returns diagnostics for an upload or caller-authored records. For an upload, it produces the same verdict as `parse`.
- `write` validates caller-authored records or a parsed file set, then emits named CSVs or ZIP bytes. Callers map SIS data to ordinary TypeScript values and specify the mode of each authored file. Derive the manifest from the files and modes actually emitted. Writing a parsed file set preserves its records and file modes.

Every public function requires JSDoc that reaches the published TypeScript declarations and describes its inputs, return value, and failure behavior.

Keep the seeded synthetic generator focused on Rostering and have it produce the new file set structure. Parsing, validation, and writing cover all three CSV areas.

## Validation results

Return a typed file set only when validation succeeds. Collect diagnostics across supplied files wherever parsing can safely continue. Errors and warnings share a format with a severity, stable code, human-readable message, and filename, CSV record number, and field where applicable. Count the header as record 1 and count quoted multiline records once. Omit raw cell values from diagnostic messages by default so integrations can log diagnostics without exposing roster data or credentials.

Reject duplicate, nested, unknown, and undeclared files. Keep the original filename available for diagnostics. Continue to accept metadata columns and vocabulary extensions permitted by the binding.

Determine processing mode per file. A single CSV contains either bulk rows or delta rows. If otherwise valid, consistent rows disagree with the manifest's mode hint, report a warning and use the row mode. Missing declared files, files supplied with an `absent` declaration, malformed declarations, and mixed bulk and delta rows within one CSV are errors.

References from bulk files to other OneRoster records must resolve in the supplied file set. A standalone delta verdict reports references outside that file set as unresolved. When the caller supplies a receiver snapshot, also check those references against its records. A target missing from both sources is a validation error. State which level of reference checking ran in the result. Snapshot validation checks reference targets. The harness verifies observed importer behavior such as what happens to existing enrollments after a user is marked `tobedeleted` or when the same package is delivered again.

## Breaking release

Make the configured API a replacement for the current package API and wire formats. Update the CLI and ingestion harness to use the same contract in that release. If the stored snapshot shape changes, use a fresh SQLite database for the updated harness and retain the existing database file. [Shared CSV contract decision](adr/0004-use-one-versioned-csv-contract.md)

## Conformance release gate

Run the official 1EdTech CSV Binding 1.2.1 reference import fixtures, including known-invalid cases, and verify representative exports across Rostering, Resources, and Gradebook with the official CSV validator. Document and explicitly resolve cases where a reference fixture appears to disagree with the binding. [1EdTech conformance testing](https://www.1edtech.org/standards/oneroster/conformance-testing)
