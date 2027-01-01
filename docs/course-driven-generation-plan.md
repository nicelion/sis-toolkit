# Course-driven baseline generation

**Planning draft for GitHub Issues.** Build and verify the generator first. The web harness follows once the public API can reproduce the reference schools below. The work items describe intended behavior and have no implementation status.

A district planner can define what each school teaches, how many sections it runs and how many students each section serves. The generator derives distinct students, appropriate teachers and believable enrollments. A school can instead continue to start from an explicit student count. Both modes can coexist in a district.

## Acceptance examples

| School | Setup | Expected result |
| --- | --- | --- |
| Elementary | Four third-grade cohorts of 25. Each takes four core subjects, Art and PE with its own cohort. One classroom teacher per cohort and one specialist per related arts subject. | 100 students, six teachers, 24 instructional sections and 600 student enrollments. With exported homerooms, totals rise to 28 sections and 700 student enrollments. |
| Middle | Grade 7 has 100 students. Math has four sections of 25 and Science has five of 20. Both are required and independently grouped. | Each seventh grader takes one of each. The sections have different mixes of classmates. No other grade enters Grade 7 Math. |
| High | Grade 9 uses a choose-one group of six Algebra and two Geometry sections of exactly 25. English I has 220 seats for grades 9–12 and is required for ninth graders. Allocate 20 seats to eligible older students from separately established populations. | 200 ninth graders, each in one math section and English I. The 20 older students retain their grades and identities. |
| Shared staffing | Two elementary schools share a music specialist on different days. Both have core teachers. | One music teacher has two school roles. Core teachers stay at one school. A visiting student uses a seat at the host school and counts toward primary headcount once. |
| Capacity conflict | 125 students require Biology with four fixed sections capped at 30. | Report a five-seat deficit and possible remedies. Do not change the section count without a policy permitting it. |

Use fixed seeds and explicit academic dates. Check the resolved plan, actual records and parsed bulk ZIP for each successful example. Include an existing student-driven district as a regression fixture.

## Phase 1 · Generator backlog

The generator owns settings, planning and synthetic records. TypeScript and CLI callers use the same rules. The OneRoster library owns the shared CSV contract, parsing, validation and packaging. Preserve existing library and CLI behavior, saved snapshots, assigned IDs and saved ZIPs.

### G1 · Resolve reusable settings and stable identities

Support elementary, middle, high, K–8, K–12 and custom templates. Resolve district defaults, school overrides, grade and offering rules, and explicit assignments with inspectable provenance. Templates exclude generated records. Separate catalog entries from session-specific school offerings, including local courses and SCED suggestions. Allow seeded school variation and explicit overrides.

Give configuration entities stable identities separate from display order and exported IDs. Verify that renaming and reordering unrelated settings leaves assignments stable. See [ADR 0009](adr/0009-reproduce-and-materialize-the-reviewed-generation-plan.md).

### G2 · Derive student populations and cohorts

Depends on G1. Follow [ADR 0007](adr/0007-derive-student-populations-by-grade.md). Each course-driven grade has exactly one source, drawn from cohorts, a course or a course group. Require explicit grade allocations where mixed-grade totals are ambiguous. Support exact sizes, target averages with seeded variation by default, and bounded ranges. Show how each grade total was derived. Preserve grade counts through district family generation.

### G3 · Assign students to sections

Depends on G2. Separate grade eligibility from grade weights. Configure required, optional, choose-one and choose-several requirements by grade. Support minimum, target and maximum course loads, derived loads and independent controls for time, staffing, load and export inclusion. Keep, combine, split or redistribute cohorts, or pin individual placements. Support mixed-grade cohorts, student programs and optional seeded interests and academic pathways after the basic model works.

Prove the three school examples. Report hard conflicts and soft deviations separately. Offer policy-controlled remedies including adding sections, overfilling or leaving seats unassigned for explicit tests.

### G4 · Plan teaching assignments across schools

Depends on G2 and G3. Support explicit or derived staffing, classroom, specialist and departmental arrangements, co-teaching, dated responsibilities and one primary teacher at a time. Separate subject, instructional category and qualifications. Support strict, preferred by default, and unrestricted qualification matching.

Apply [ADR 0008](adr/0008-plan-shared-staff-and-visiting-students-across-schools.md). Verify single-school defaults, explicit sharing, core assignment restrictions, visiting students and shared identities. Account for sections, daily and cycle teaching time, preparations and planning periods.

### G5 · Resolve timetables and explain conflicts

Depends on G3 and G4. Provide roster-only, periods and master schedule levels independently of population mode. Model bell schedules, breaks, weekday and rotating patterns, different course durations in one school year, teacher availability and travel. Report unchecked constraints when timing detail is absent.

Use deterministic, bounded search and repair with fast, balanced by default, and thorough strategies. Distinguish proven contradictions from exhausted searches. Identify affected entities, expected and actual values, severity and proposed fixes. Test the capacity example, rotating specialists, nonoverlapping semester courses and conflicting fixed assignments.

### G6 · Preview, reproduce and materialize a baseline

Depends on G1–G5. Preview the resolved plan before creating records. Allow independent seeded rerolls and locked assignments. Preserve versioned recipes, explicit overrides and the actual baseline. Verify that preview and generation agree and that rerolling names preserves placements and family relationships.

Expose progress, cancellation, in-memory generation and incremental output after resolving shared dependencies. Validate full rosters independently of exported subsets. Keep exceptional but valid arrangements and isolated invalid-package tests separate from ordinary generation.

### G7 · Represent the baseline for different receivers

Depends on G6. Apply [ADR 0010](adr/0010-represent-one-roster-through-exchange-profiles.md). Test school and district ownership, persistent and annual courses, homeroom and subject combinations, session hierarchies, explicit dates, period labels, role mappings and opt-in metadata. Trace exported rows and omissions to internal entities. Keep one user per person across roles and schools. Parse and validate ZIPs with the shared library.

### G8 · Verify the public API and establish benchmarks

Depends on G6 and G7. Document recipes and run the acceptance examples programmatically. Benchmark 500, 3,000, 5,000, 25,000 and 100,000 students, plus a 500,000-student stress fixture. The 100,000-student target applies to roster-only generation. Report measured limits for scheduling separately. Measure runtime, peak memory, validation and ZIP creation. Add persistence timing in phase 2. These are proposed test sizes, not measured capabilities.

**Phase gate.** Demonstrate deterministic plans, valid exported examples, actionable failures, cancellation and compatibility before building the web experience. Run the workspace checks for library or CLI changes.

## Phase 2 · Web harness backlog

All items depend on the phase 1 gate. Use the generator's public API for every calculation. Keep local SQLite state and the loopback-only Node backend in the harness.

- **W1 · Configure schools.** Provide quick, guided and advanced views over one configuration. Show inherited values, resets and impact previews. Support reusable templates, school duplication, bulk application and JSON portability.
- **W2 · Edit offerings.** After W1, provide a district catalog, school offering table, SCED selection, inline and bulk editing, section detail and configuration CSV import with validation, preview and export. Keep configuration CSV separate from OneRoster files.
- **W3 · Inspect the plan.** After W2, show population, students, courses, staffing and schedules. Link diagnostics to settings. Preview proposed fixes and support locks and rerolls before commitment.
- **W4 · Save and reopen.** After W3, run cancellable background generation, report progress and atomically save the reviewed baseline. Verify restart, identical identities and records, cancellation safety and persistence timings.
- **W5 · Inspect the exchange.** After W4, compare internal entities with exported rows and omissions under selected profiles. Verify the downloaded ZIP against the library and preserve exact bytes for retries.

## Scope boundary

Keep current scenario and delivery behavior intact. Defer the scenario engine, templates for changes, enhanced transfers and rollover, simulation clock, event generation, delivery orchestration and receiver automation. [ADR 0011](adr/0011-preserve-roster-continuity-as-the-district-changes.md) records future direction only. Summer school and overlapping school years are outside this pass.
