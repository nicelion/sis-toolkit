# Derive student populations from one source per grade

The same students can fill seats in several courses, so adding enrollment counts overstates a school’s population. In course-driven generation, each grade has one population source drawn from cohorts, a course, or a group of courses, with explicit grade allocations when mixed-grade totals are ambiguous. This keeps the population stable when other courses need more seats and lets schools retain student-driven generation independently.

## Consequences

The generator uses the resulting grade counts for family grouping and enrollment planning. It reports conflicts before generation when meeting enrollment requirements would change an explicit section count or breach a hard limit, unless the user has selected a policy that permits that change.
