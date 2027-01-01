<script lang="ts">
	import type { UserRow } from '#lib/roster.js';
	import type { RosterScenario } from '#lib/roster-scenario.js';

	let {
		operations,
		users
	}: {
		operations: RosterScenario['operations'];
		users: Pick<UserRow, 'sourcedId' | 'givenName' | 'familyName'>[];
	} = $props();

	let selections = $derived(operations.filter((operation) => operation.kind === 'departure'));
	let userNames = $derived(
		new Map<string, string>(
			users.map(({ sourcedId, givenName, familyName }) => [sourcedId, `${givenName} ${familyName}`])
		)
	);
</script>

{#each selections as operation (operation)}
	<div class="mt-4">
		<h3 class="text-sm font-semibold">
			{operation.group === 'student' ? 'Departing students' : 'Departing staff'}
		</h3>
		<ul class="mt-1 list-inside list-disc text-sm">
			{#each operation.selectedUserIds as userId (userId)}
				<li>
					{userNames.get(userId)}
					<span class="font-mono text-slate-600">{userId}</span>
				</li>
			{/each}
		</ul>
	</div>
{/each}
