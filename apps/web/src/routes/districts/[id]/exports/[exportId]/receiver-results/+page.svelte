<script lang="ts">
	import { resolve } from '$app/paths';
	import {
		attempts,
		deliveryStatuses,
		duplicateStatuses,
		importOutcomes,
		observationNoteLimit
	} from '#lib/receiver-results.js';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

<svelte:head><title>Receiver results | OneRoster</title></svelte:head>

<a
	class="text-sm font-semibold text-teal-800 hover:underline"
	href={resolve('/districts/[id]/exports/[exportId]', data.params)}
>
	← Export preview
</a>
<div class="mt-4 flex flex-wrap items-start justify-between gap-4">
	<div class="min-w-0">
		<h1 class="text-3xl font-bold tracking-tight text-slate-950 sm:text-4xl">Receiver results</h1>
		<p class="mt-2 font-mono text-sm break-all text-slate-600">{data.archive.filename}</p>
		<p class="mt-1 text-sm text-slate-600">Roster revision {data.archive.revision}</p>
	</div>
	<a
		class="primary-button"
		href={resolve('/districts/[id]/exports/[exportId]/download', data.params)}
		download
	>
		Download ZIP
	</a>
</div>

<form method="POST" class="mt-7 rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
	<h2 class="text-lg font-semibold">Record an observation</h2>
	{#if form?.error}
		<p
			role="alert"
			class="mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900"
		>
			{form.error}
		</p>
	{/if}
	<div class="mt-4 grid gap-4 sm:grid-cols-2">
		<label class="text-sm font-medium">
			Attempt
			<select name="attempt" class="form-input" value={form?.values.attempt ?? 'initial'}>
				{#each Object.entries(attempts) as [value, label] (value)}
					<option {value}>{label}</option>
				{/each}
			</select>
		</label>
		<label class="text-sm font-medium">
			Delivery status
			<select
				name="deliveryStatus"
				class="form-input"
				value={form?.values.deliveryStatus ?? 'unknown'}
			>
				{#each Object.entries(deliveryStatuses) as [value, label] (value)}
					<option {value}>{label}</option>
				{/each}
			</select>
		</label>
		{#if data.comparisons.length}
			<label class="text-sm font-medium sm:col-span-2">
				Comparison ZIP (optional)
				<select
					name="comparisonExportId"
					class="form-input"
					value={form?.values.comparisonExportId ?? ''}
				>
					<option value="">None</option>
					{#each data.comparisons as comparison (comparison.id)}
						<option value={comparison.id}>
							{comparison.filename} · Roster revision {comparison.revision}
						</option>
					{/each}
				</select>
			</label>
		{/if}
		<label class="text-sm font-medium sm:col-span-2">
			Expected receiver behavior
			<textarea
				name="expected"
				class="form-input"
				rows="3"
				maxlength={observationNoteLimit}
				required>{form?.values.expected ?? ''}</textarea
			>
		</label>
		<label class="text-sm font-medium">
			Import outcome
			<select
				name="importOutcome"
				class="form-input"
				value={form?.values.importOutcome ?? 'unknown'}
			>
				{#each Object.entries(importOutcomes) as [value, label] (value)}
					<option {value}>{label}</option>
				{/each}
			</select>
		</label>
		<div class="grid grid-cols-2 gap-3">
			{#each [['duplicateUsers', 'Duplicate users'], ['duplicateAssignments', 'Duplicate assignments']] as const as [field, label] (field)}
				<label class="text-sm font-medium">
					{label}
					<select name={field} class="form-input" value={form?.values[field] ?? 'unknown'}>
						{#each Object.entries(duplicateStatuses) as [value, label] (value)}
							<option {value}>{label}</option>
						{/each}
					</select>
				</label>
			{/each}
		</div>
		<label class="text-sm font-medium sm:col-span-2">
			Observed receiver behavior
			<textarea name="observed" class="form-input" rows="3" maxlength={observationNoteLimit}
				>{form?.values.observed ?? ''}</textarea
			>
		</label>
	</div>
	<button class="primary-button mt-5" type="submit">Save observation</button>
</form>

<section class="mt-7 rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
	<h2 class="text-lg font-semibold">Observation history</h2>
	<ul class="mt-3 divide-y divide-slate-200">
		{#each data.observations as observation (observation.id)}
			{@const comparison = data.comparisons.find(({ id }) => id === observation.comparisonExportId)}
			<li class="py-4">
				<div class="flex flex-wrap items-baseline justify-between gap-x-4">
					<h3 class="font-semibold">{attempts[observation.attempt]}</h3>
					<time class="text-sm text-slate-600" datetime={observation.recordedAt}>
						{observation.recordedAt.slice(0, 19).replace('T', ' ')} UTC
					</time>
				</div>
				{#if comparison}
					<p class="mt-2 text-sm text-slate-600">
						Compared with
						<a
							class="font-semibold break-all text-teal-800 hover:underline"
							href={resolve('/districts/[id]/exports/[exportId]', {
								id: data.params.id,
								exportId: comparison.id
							})}
						>
							{comparison.filename}
						</a>
						· Roster revision {comparison.revision}
					</p>
				{/if}
				<dl class="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
					<div>
						<dt class="font-medium">Delivery status</dt>
						<dd>{deliveryStatuses[observation.deliveryStatus]}</dd>
					</div>
					<div>
						<dt class="font-medium">Import outcome</dt>
						<dd>{importOutcomes[observation.importOutcome]}</dd>
					</div>
					<div>
						<dt class="font-medium">Duplicate users</dt>
						<dd>{duplicateStatuses[observation.duplicateUsers]}</dd>
					</div>
					<div>
						<dt class="font-medium">Duplicate assignments</dt>
						<dd>{duplicateStatuses[observation.duplicateAssignments]}</dd>
					</div>
				</dl>
				<dl class="mt-3 grid gap-3 text-sm">
					<div>
						<dt class="font-medium">Expected receiver behavior</dt>
						<dd class="break-words whitespace-pre-wrap">{observation.expected}</dd>
					</div>
					<div>
						<dt class="font-medium">Observed receiver behavior</dt>
						<dd class="break-words whitespace-pre-wrap">
							{observation.observed || 'No receiver response recorded.'}
						</dd>
					</div>
				</dl>
			</li>
		{:else}
			<li class="py-2 text-sm text-slate-600">No observations yet.</li>
		{/each}
	</ul>
</section>
