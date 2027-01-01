# OneRoster CSV Binding 1.2.1 verification

On 2026-12-14 the package was checked against the original ZIPs and loose CSVs from [1EdTech’s OneRoster 1.2.1 conformance test set](https://www.1edtech.org/standards/oneroster/conformance-testing). These checks cover example files and do not establish product certification.

## Reproduce the import comparison

Run either command from the workspace root.

```sh
# Run the regular regression tests for the official cases only
pnpm --filter @nicelion/oneroster test tests/conformance.test.ts

# Build and compare directly with the official labels
pnpm --filter @nicelion/oneroster test:conformance
```

The [test loader](../packages/oneroster/tests/official-fixtures.ts) reads the original [1EdTech archive](../packages/oneroster/tests/fixtures/1edtech/README.md) from the checkout and checks its SHA-256 before unpacking. A missing or altered archive fails the suite. No download or cache is needed.

The library build and `prepack` hook run [the package check](../packages/oneroster/checks/pack.mjs). It inspects npm’s proposed file list and rejects test directories, fixture files, and ZIP archives even under `dist/`.

The [tests](../packages/oneroster/tests/conformance.test.ts) pair each original nested ZIP with the separate CSV folder of the same name. They pass the ZIP bytes and the folder's original filenames and bytes independently to `parse` and `validate`. The inventory covers 1,347 ZIPs and 15,262 CSVs, including VRb001 through VRb008, which the supplied HTML descriptions omit.

The **strict command** reads the expected verdict from `ValidFileSet` or `InvalidFileSet`. It reports every disagreement as a failure and writes per-case results and diagnostics to `packages/oneroster/tmp/conformance-results.json`. Valid examples run standalone. Invalid examples run both standalone and with an explicitly empty receiver, using the latter verdict for comparison so missing external targets can be detected.

The **regular tests**, included in `pnpm check`, run the same files against the source entry point. They verify that the exact 23 disagreements and 38 receiver-dependent cases documented below remain unchanged. A new disagreement or a newly matching case triggers review. The library itself has no fixture-specific exceptions.

Both input formats gave the same verdict for every case and the same typed records on success. The table counts each case once.

| Area | Valid accepted standalone | Invalid rejected standalone | Invalid rejected with empty receiver |
| --- | ---: | ---: | ---: |
| Rostering | 182/184 | 520/535 | 535/535 |
| Resources | 22/24 | 136/150 | 145/150 |
| Outcomes | 62/68 | 364/386 | 378/386 |
| All | 266/276 | 1020/1071 | 1058/1071 |

All 317 accepted standalone file sets also wrote and reparsed successfully. This supplementary check establishes that the rewritten files remain valid. No standalone rejection turned into an acceptance with an empty receiver.

## Configuration compatibility

Run the [configuration suite](../packages/oneroster/tests/configuration/) from the workspace root.

```sh
pnpm --filter @nicelion/oneroster test:compatibility
```

These offline tests also run in `pnpm check`. They check the behavior of the library's configuration options separately from the strict comparison with 1EdTech labels.

| Check | Inputs and expectations |
| --- | --- |
| Global header settings | All eight combinations of `allowUnorderedHeaders`, `ignoreUnknownHeaders`, and `allowMissingOptionalHeaders` run against all 1,347 original ZIPs and their loose CSV counterparts. That gives 21,552 comparisons with the default parser. |
| Required files | Each of the 21 filenames is required independently against every original ZIP and loose CSV set. A missing file must add exactly one `required_file` error and leave other diagnostics unchanged. |
| Header rules | One original package per file type supplies the header names. Tests exercise all four presence and parsing combinations for each of 76 optional columns and reject disabling either rule for all 129 mandatory columns. Counts include repeated names across file types. |
| Field failures | 21 original invalid cases isolate malformed values, paired lists, and missing references. Skipping the affected column must produce a warning. A rule on a different file must leave its namesake's reference check active. |

In this distribution, relaxing global header rules alone leaves every standalone verdict unchanged. Each input format yields 152 missing-column warnings when omissions are allowed and 45 ordering warnings when reordering is allowed. For example, `IRb387` and `IRd387` omit the optional `identifier` header but retain the extra cell in the data row. The parser must still report `invalid_width`.

Supplemental tests edit copies in memory. They remove columns together with their cells, move complete columns, and add vendor fields to isolate each option in bulk and delta exchanges. They also check per-file overrides, retained values, previews, and ZIP re-exports. These derived cases have no official verdict and never change the checked-in archive. Individual rules and selected interactions are covered. The suite does not enumerate every possible multi-file and multi-column combination.

## [CSV binding](https://www.imsglobal.org/spec/oneroster/v1p2/bind/csv/) decisions

Ten ValidFileSet rejections

* VRb155, VRd155 — both classes and enrollments reference an ext:technicalCollege through schoolSourcedId. §§3.4 and 3.9 explicitly require type school. Extensible organization types do not change that constraint.
* VCb101, VCd101 — classes reference district, local, national, state and department through schoolSourcedId (§3.4). VCb101 also repeats ROLE_8 in roles.csv (§3.18). Its manifest mode mismatch alone would only warrant a warning (§3.1).
* VOb006, VOb007 — the former lacks results.csv for RESULT_001 (§3.17), the latter lacks lineItems.csv for LI_001 (§3.12). §3 requires complete Bulk references. The corresponding Delta fixtures can rely on receiver data.
* VOb120, VOd120, VOb124, VOd124 — the result objectives in 120 and line item objectives in 124 use a bare UUID with source `case`. §§3.10 and 3.15 require a UUID URN, so the parser rejects these rows. The synthetic Gradebook examples use `urn:uuid:` followed by the UUID and passed independent validation in both modes.

Thirteen InvalidFileSet acceptances in both contexts

* ICd306, ICd312, ICd318 — BROKEN_SID is a unique legal assignment sourcedId in classResources, courseResources and userResources respectively. No row references the previous ID. There is no constraint tying those IDs to a known external value (§3 and §§3.5, 3.6, 3.21).
* ICd309, ICd314 — members are identical to VCd105. Assignment titles are optional in classResources and courseResources (§§3.5, 3.6).
* IOb212, IOd212, IOb213, IOd213 — §3.11 marks each line item score bound optional. Minimum-only (212) and maximum-only (213) are valid. §3.16 still applies to each supplied bound.
* IOb231, IOd231 — scoreScaleValue uses the same brace-delimited mappings as valid examples. §3.19 allows strings and does not prohibit spaces after the colon.
* IOb243, IOd243 — source unknown permits a string such as BROKEN_LEARNING_OBJECTIVE_ID. §3.15 applies the UUID URN constraint to CASE.

## 38 receiver-dependent invalid Delta cases

§3 treats Delta records as changes to receiver data. The following were accepted standalone. Every one failed with missing_reference when the receiver was explicitly empty. The comparison checks this diagnostic for every ID below.

* Rostering (§§3.4, 3.7, 3.9, 3.13, 3.18, 3.20, 3.22) — IRd210 IRd211 IRd212 IRd217 IRd218 IRd234 IRd235 IRd236 IRd245 IRd246 IRd250 IRd253 IRd254 IRd259 IRd262
* Resources (§§3.5, 3.6, 3.21) — ICd301 ICd310 ICd311 ICd315 ICd316 ICd321 ICd322 ICd323 ICd324
* Outcomes (§§3.10–3.12, 3.16, 3.17, 3.19) — IOd208 IOd209 IOd210 IOd211 IOd216 IOd217 IOd228 IOd229 IOd230 IOd234 IOd235 IOd238 IOd239 IOd246

## Independent CSV export checks, 2026-12-13

Six synthetic archives from the built Node entry point passed the [official 1EdTech CSV ZIP validator](https://onerostervalidator.imsglobal.org:8443/oneroster-server-cts-webapp/fileValidation/1). All six HTML reports show the expected filename, Processing Version 1.2, Valid submitted file(s), and Conformant. These results concern the example files only. No account, personal data, email, or certification request was used.

| Synthetic example | Data files excluding Manifest | Bulk | Delta |
| --- | ---: | --- | --- |
| Rostering | 9 | Conformant | Conformant |
| Resources with Rostering | 13 | Conformant | Conformant |
| Gradebook with Rostering | 17 | Conformant | Conformant |

Each data file contains one record. The Resources and Gradebook examples include the roster targets so all references resolve. Each area uses a single mode per ZIP. Bulk rows leave processing fields blank. Delta rows are active additions as of 2025-10-12T12:00:00.000Z. The combined examples cover all 21 data files in both modes.

## Reproduce the exports

After building, run this command with a new empty output directory.

```sh
node packages/oneroster/checks/exports.mjs /path/to/empty-directory
```

The generator validates each ZIP locally and checks the SHA-256 of its uncompressed members concatenated in filename order against the six reviewed archives. This comparison ignores variable ZIP timestamps. To repeat the independent check, upload one generated synthetic ZIP at a time to the validator, choose Run Conformance Checks, verify the filename, processing version and status, then choose Start Over. The script makes no network requests.

## Shipped package

The package build exercises Node import and require and the browser export condition. It compiles external consumer examples against the emitted declarations and checks callable signatures for JSDoc. A Chrome 158 run also exercised the browser bundle with File and Blob uploads, ZIP bytes and ArrayBuffer, named strings and bytes, malformed inputs, duplicate names and invalid writes.
