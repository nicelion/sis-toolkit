# Represent the same district through multiple exchange profiles

Receivers can expect different course identities and classroom arrangements for the same students. Apply an exchange profile to a saved roster snapshot so users can compare those representations without regenerating the district. Keep the profile independent of delivery settings and use the shared versioned CSV contract from [ADR 0004](0004-use-one-versioned-csv-contract.md) for validation and packaging.

## Consequences

- Keep district-wide user identities and organization roles independent of how classes are represented. Preserve cohorts, meeting patterns and teaching responsibilities internally even when the exchange omits them.
- Default to school-owned courses. Allow shared district courses, persistent or annual course identities, and new section identities for each new instructional offering.
- Elementary templates default to homeroom and subject classes. Support either alone for core instruction, with related arts controlled separately.
- Realistic templates include explicit membership and enrollment dates. Allow optional dates and periods to be omitted and keep custom metadata opt-in.
- Show how internal records correspond to exported rows and which details the profile omits. Retain the exact ZIP and source revisions for retries as required by [ADR 0001](0001-persist-roster-snapshots-and-exports.md).
