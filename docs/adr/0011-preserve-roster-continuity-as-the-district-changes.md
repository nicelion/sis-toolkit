# Preserve roster continuity as the district changes

**Status** — Deferred. This decision records future lifecycle work. The current generation pass leaves existing scenario behavior intact and excludes the scenario engine, simulation clock and automated activity generation.

Reapplying baseline population targets after a withdrawal would invent replacement students, and rebuilding a timetable for an arrival could disrupt unrelated enrollments. Apply dated changes to the saved roster and preserve unaffected placements by default. Preview broader repairs or rebalancing only when explicitly selected.

## Consequences

- Match transfers against prior coursework and flag unresolved placements. Staff replacements can change teaching responsibility while preserving the section and its students.
- During school-year rollover, place returning students before generating additional students. Surface capacity conflicts and make filling a shortfall an explicit choice. Commit the reviewed rollover as one atomic change.
- Advance the simulation clock through ordered, dated scenarios, retaining each successful snapshot. Keep generation of a seeded activity calendar separate from applying it, creating exports and delivering files.
- Defer summer school and overlapping academic years. Courses with different durations within one academic year remain in scope.
