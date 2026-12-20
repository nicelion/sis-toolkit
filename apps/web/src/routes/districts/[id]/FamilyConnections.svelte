<script lang="ts">
	import { resolve } from '$app/paths';
	import type { PageData } from './$types';
	type Browser = NonNullable<NonNullable<PageData['dashboard']>['browser']>;
	let {
		connections,
		id,
		query
	}: { connections: NonNullable<Browser['connections']>; id: string; query: string } = $props();
	let { person, adult, links, siblings, families } = $derived(connections);
</script>

{#if adult}
	<h2 class="text-2xl font-bold">{person.name}</h2>
	<div class="grid gap-2 rounded-xl border border-slate-200 bg-white p-5 text-sm wrap-anywhere">
		<p>Email {person.email || '—'}</p>
		<p>Schools {person.schools.join(', ') || '—'}</p>
		<p>sourcedId <code>{person.id}</code></p>
	</div>
{/if}
{#snippet member(row: typeof person, directory: string)}
	<a
		class="font-semibold text-teal-800 hover:underline"
		href={resolve(
			`/districts/[id]?${query}&directory=${directory}&record=${encodeURIComponent(row.id)}`,
			{ id }
		)}
	>
		{row.name}
	</a>
	<p class="text-slate-600">{row.schools.join(', ') || 'No current school'}</p>
{/snippet}
<section aria-label={adult ? 'Linked students' : 'Adult contacts'} class="grid gap-3 text-sm">
	<h3 class="text-lg font-semibold">{adult ? 'Linked students' : 'Adult contacts'}</h3>
	{#each links as row (row.id)}
		<div class="rounded-xl border border-slate-200 bg-white p-4">
			{@render member(row, adult ? 'students' : 'adults')}
			<p>
				{row.relationship
					?.replace(/([a-z])([A-Z])/g, '$1 $2')
					.replace(/^./, (s) => s.toUpperCase()) ?? 'Relationship unknown'} · {row.guardian ===
				undefined
					? 'Guardianship unknown'
					: row.guardian
						? 'Guardian'
						: 'Non-guardian'}
			</p>
		</div>
	{:else}
		<p>No direct links recorded.</p>
	{/each}
</section>
{#if !adult}
	<h3 class="text-lg font-semibold">Siblings</h3>
	{#each siblings as sibling (sibling.id)}
		<div class="rounded-xl border border-slate-200 bg-white p-4 text-sm">
			{@render member(sibling, 'students')}
		</div>
	{:else}<p>{families.length ? 'No siblings recorded.' : 'Primary family unknown.'}</p>
	{/each}
{/if}
{#each families as family (family)}
	<a
		class="font-semibold text-teal-800 hover:underline"
		href={resolve(
			`/districts/[id]/families?${query}&family=${encodeURIComponent(family)}&person=${encodeURIComponent(person.id)}`,
			{ id }
		)}
	>
		Family {family}
	</a>
{/each}
