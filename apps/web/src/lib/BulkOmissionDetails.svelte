<script lang="ts">
	import type { BulkOmission } from '#lib/server/bulk-omission.js';

	let { details }: { details: BulkOmission } = $props();
</script>

<p class="mt-1 text-sm text-slate-700">
	{details.user.name}
	<span class="font-mono break-all">({details.user.sourcedId})</span>
</p>
<h3 class="mt-4 text-sm font-semibold">Omitted rows</h3>
<ul class="mt-2 divide-y divide-slate-200 border-y border-slate-200 text-sm">
	{#each details.omitted as row (`${row.file}/${row.sourcedId}`)}
		<li class="flex flex-wrap justify-between gap-x-4 px-1 py-2">
			<span class="font-mono">{row.file}.csv</span>
			<span class="font-mono break-all">{row.sourcedId}</span>
		</li>
	{/each}
</ul>
{#if details.agentReferences.length}
	<h3 class="mt-4 text-sm font-semibold">Changed references in users.csv</h3>
	<ul class="mt-2 divide-y divide-slate-200 border-y border-slate-200 text-sm">
		{#each details.agentReferences as reference (reference.sourcedId)}
			<li class="px-1 py-2">
				<p class="font-mono break-all">{reference.sourcedId} · agentSourcedIds</p>
				<dl class="mt-1 grid grid-cols-[4rem_minmax(0,1fr)] gap-y-1 text-slate-700">
					<dt>Before</dt>
					<dd class="font-mono break-all">{reference.before.join(', ')}</dd>
					<dt>After</dt>
					<dd class="font-mono break-all">{reference.after.join(', ') || '(empty)'}</dd>
				</dl>
			</li>
		{/each}
	</ul>
{/if}
