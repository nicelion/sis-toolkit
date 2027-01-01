<script lang="ts">
	import type { RosterRecordChange } from '#lib/roster-scenario.js';

	let { changes }: { changes: RosterRecordChange[] } = $props();

	const labels = {
		academicSessions: 'Academic session',
		orgs: 'Organization',
		courses: 'Course',
		classes: 'Class',
		users: 'User',
		roles: 'Role',
		enrollments: 'Class enrollment'
	};

	function changedFields({ before, after }: RosterRecordChange) {
		const previous = new Map<string, unknown>(Object.entries(before ?? {}));
		const current = new Map<string, unknown>(Object.entries(after ?? {}));
		return [...new Set([...previous.keys(), ...current.keys()])]
			.filter((key) => JSON.stringify(previous.get(key)) !== JSON.stringify(current.get(key)))
			.map((key) => ({ key, previous: previous.get(key), current: current.get(key) }));
	}

	function displayValue(field: string, value: unknown) {
		if (value === undefined || value === '') return '—';
		if (field === 'enabledUser') return value ? 'Enabled' : 'Disabled';
		return typeof value === 'string' ? value : JSON.stringify(value);
	}
</script>

<ul class="mt-4 grid gap-3">
	{#each changes as change (`${change.file}/${change.sourcedId}`)}
		{@const user = change.file === 'users' ? (change.after ?? change.before) : undefined}
		{@const assignment =
			change.file === 'roles' || change.file === 'enrollments'
				? (change.after ?? change.before)
				: undefined}
		<li class="min-w-0 rounded-lg border border-slate-200 p-4">
			<p class="font-semibold">
				{#if user}
					{user.givenName} {user.familyName}
				{:else}
					{labels[change.file]}
				{/if}
				<span class="ml-1 font-mono text-sm font-normal wrap-anywhere text-slate-600">
					{change.sourcedId}
				</span>
			</p>
			{#if assignment}
				<p class="mt-1 text-sm text-slate-600">
					{assignment.role} · User {assignment.userSourcedId} ·
					{#if 'classSourcedId' in assignment}
						School {assignment.schoolSourcedId} · Class {assignment.classSourcedId}
					{:else}
						Organization {assignment.orgSourcedId}
					{/if}
				</p>
			{/if}
			<div class="mt-3 overflow-x-auto">
				<table class="w-full text-left text-sm">
					<thead class="border-b border-slate-200 text-slate-600">
						<tr>
							<th scope="col" class="py-1 pr-3">Field</th>
							<th scope="col" class="py-1 pr-3">Before</th>
							<th scope="col" class="py-1">After</th>
						</tr>
					</thead>
					<tbody class="divide-y divide-slate-100">
						{#each changedFields(change) as field (field.key)}
							<tr>
								<th scope="row" class="py-1 pr-3 font-mono font-normal">{field.key}</th>
								<td class="py-1 pr-3">{displayValue(field.key, field.previous)}</td>
								<td class="py-1">{displayValue(field.key, field.current)}</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		</li>
	{/each}
</ul>
