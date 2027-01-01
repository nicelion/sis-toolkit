<script lang="ts">
	import { terminalGrade, type GradeStudent } from '#lib/grade-progression.js';
	import type { RosterOperation } from '#lib/roster-scenario.js';

	let {
		candidates,
		operations,
		students
	}: {
		candidates: string[];
		operations: readonly RosterOperation[];
		students: GradeStudent[];
	} = $props();

	const graduates = $derived(
		new Set(
			operations.flatMap((operation) => (operation.kind === 'graduation' ? operation.userIds : []))
		)
	);
	const candidatesById = $derived(new Set(candidates));
	const eligible = $derived(students.filter(({ sourcedId }) => candidatesById.has(sourcedId)));
</script>

{#if eligible.length}
	<div class="mt-4 rounded-lg border border-slate-200 p-4">
		<h3 class="font-semibold">Grade {terminalGrade} Graduation decisions</h3>
		<ul class="mt-2 grid max-h-52 gap-2 overflow-y-auto text-sm">
			{#each eligible as student (student.sourcedId)}
				<li>
					{student.givenName}
					{student.familyName}
					<span class="text-slate-600">· {student.sourcedId}</span>
					· {graduates.has(student.sourcedId)
						? 'Graduate on the Effective date'
						: 'Available for Graduation'}
				</li>
			{/each}
		</ul>
	</div>
{/if}
