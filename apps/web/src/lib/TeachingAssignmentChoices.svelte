<script lang="ts">
	import type { RosterScenario } from '#lib/roster-scenario.js';
	import type { StaffRoleRoster } from '#lib/staff-role-change.js';

	let {
		operations,
		roster,
		effectiveDate
	}: {
		operations: RosterScenario['operations'];
		roster: StaffRoleRoster;
		effectiveDate: string;
	} = $props();

	const choices = $derived(
		operations.flatMap((operation) =>
			operation.kind === 'staff-role-change' ? operation.teachingAssignments : []
		)
	);
	const enrollmentClasses = $derived(
		new Map<string, string>(
			roster.enrollments.map(({ sourcedId, classSourcedId }) => [sourcedId, classSourcedId])
		)
	);
	const classTitles = $derived(
		new Map<string, string>(roster.classes.map(({ sourcedId, title }) => [sourcedId, title]))
	);
</script>

{#if choices.length}
	<h3 class="mt-4 font-semibold">Teaching assignments</h3>
	<ul class="mt-2 space-y-1 text-sm text-slate-700">
		{#each choices as { enrollmentId, action }, index (index)}
			{@const classId = enrollmentClasses.get(enrollmentId)}
			<li>
				{classId ? classTitles.get(classId) : 'Class enrollment'}
				(<span class="font-mono">{enrollmentId}</span>) ·
				{action === 'end' ? `Ends ${effectiveDate}` : 'Continues'}
			</li>
		{/each}
	</ul>
{/if}
