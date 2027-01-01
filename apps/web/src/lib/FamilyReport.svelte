<script lang="ts">
	import type { familyReport } from '@nicelion/oneroster-generator';

	let { report }: { report: ReturnType<typeof familyReport> } = $props();
	const percent = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 2 });
	function label(value: string) {
		return (
			value.charAt(0).toUpperCase() +
			value.slice(1).replace(/[A-Z]/g, (letter) => ' ' + letter.toLowerCase())
		);
	}
</script>

<details class="mt-5 border-t border-slate-200 pt-4">
	<summary class="cursor-pointer font-semibold text-teal-800">
		Family report · {report.counts.students} students · {report.counts.adults} distinct contacts
	</summary>
	<dl class="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
		{#each Object.entries(report.counts) as [key, value] (key)}
			<div class="rounded-lg bg-slate-50 p-3">
				<dt class="text-sm text-slate-600">
					{key === 'pairs' ? 'Student–adult pairs' : label(key)}
				</dt>
				<dd class="text-xl font-semibold tabular-nums">{value}</dd>
			</div>
		{/each}
	</dl>
	{#each report.notes as note (note)}
		<p class="mt-3 text-sm text-slate-600">{note}</p>
	{/each}
	{#if report.comparisons.length}
		<div class="mt-4 overflow-x-auto">
			<table class="w-full text-right text-sm tabular-nums">
				<thead class="bg-slate-100">
					<tr>
						<th class="p-2 text-left">Distribution</th><th class="p-2">Requested</th><th
							class="p-2"
						>
							Observed
						</th><th class="p-2">Count</th>
					</tr>
				</thead>
				<tbody>
					{#each report.comparisons as row (row.group + row.category)}
						<tr class="border-b border-slate-200">
							<th class="p-2 text-left font-normal">{row.group} · {label(row.category)}</th>
							<td class="p-2">{percent.format(row.requested)}</td>
							<td class="p-2">{row.observed === null ? '—' : percent.format(row.observed)}</td>
							<td class="p-2 whitespace-nowrap">{row.count} / {row.total}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{/if}
</details>
