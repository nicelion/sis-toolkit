<script lang="ts">
	import SendExport from '#lib/SendExport.svelte';
	import { rosterQuery } from '#lib/roster-navigation.js';
	import { page } from '$app/state';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { exportFiles, resolveExportFiles, type ExportFile } from '#lib/export-selection.js';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let contextQuery = $derived(rosterQuery(page.url.searchParams));
	let requested = $state<ExportFile[] | undefined>(undefined);
	let submitting = $state(false);
	let available = $derived(exportFiles.filter((file) => (data.counts?.[file] ?? 0) > 0));
	let selected = $derived(requested ?? available);
	let included = $derived(resolveExportFiles(selected));
	let requiredBy = $derived(
		Object.fromEntries(
			exportFiles.map((file) => [
				file,
				selected.filter(
					(other) =>
						other !== file && !isUserRolePair(file, other) && resolveExportFiles([other]).has(file)
				)
			])
		) as Record<ExportFile, ExportFile[]>
	);

	function isUserRolePair(a: ExportFile, b: ExportFile) {
		return (a === 'users' && b === 'roles') || (a === 'roles' && b === 'users');
	}

	function toggle(file: ExportFile, checked: boolean) {
		const pair = exportFiles.filter((other) => other === file || isUserRolePair(file, other));
		requested = checked
			? [...new Set([...selected, ...pair])]
			: selected.filter((other) => !pair.includes(other));
	}

	let phase = $state('');
	let jobUrl = $state('');
	function generate({ formData }: { formData: FormData }) {
		const job = crypto.randomUUID();
		formData.set('job', job);
		const url = resolve('/districts/[id]/exports/generation', { id: data.id }) + '?job=' + job;
		jobUrl = url;
		phase = 'Starting generation';
		const finish = submit();
		async function poll() {
			const status: unknown = await fetch(url)
				.then((response) => response.json())
				.catch(() => null);
			if (jobUrl !== url) return;
			if (typeof status === 'string') phase = status;
			timer = setTimeout(() => void poll(), 200);
		}
		let timer = setTimeout(() => void poll(), 30);
		return async (options: Parameters<typeof finish>[0]) => {
			clearTimeout(timer);
			jobUrl = '';
			phase = '';
			await finish(options);
		};
	}

	function submit() {
		submitting = true;
		return async ({ update }: { update: () => Promise<void> }) => {
			try {
				await update();
			} finally {
				submitting = false;
			}
		};
	}
</script>

<svelte:head><title>Roster exports | OneRoster</title></svelte:head>

<a
	class="text-sm font-semibold text-teal-800 hover:underline"
	href={resolve(`/districts/[id]?settings&${contextQuery}`, { id: data.id })}
>
	← District settings
</a>
<a
	class="ml-4 text-sm font-semibold text-teal-800 hover:underline"
	href={resolve(`/districts/[id]?${contextQuery}`, { id: data.id })}
>
	Dashboard
</a>
<h1 class="mt-4 text-3xl font-bold tracking-tight text-slate-950 sm:text-4xl">Roster exports</h1>
<p class="mt-2 text-slate-600">{data.districtName}</p>

{#if data.timing}
	<section aria-label="Generation timing" class="mt-2 text-sm text-slate-600">
		Generation {Math.round(data.timing.generation_ms)} ms · Persistence before commit {Math.round(
			data.timing.persistence_ms
		)} ms
		<a
			class="ml-3 text-teal-800 underline"
			href={resolve('/districts/[id]/exports/recipe', { id: data.id })}
			download
		>
			Download generation recipe
		</a>
	</section>
{/if}
{#if form?.error}
	<p role="alert" class="mt-5 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-900">
		{form.error}
	</p>
{/if}

{#if data.counts && data.revision !== undefined}
	<a
		class="secondary-button"
		href={resolve(`/districts/[id]/exports/exchange?revision=${data.revision}`, { id: data.id })}
	>
		Exchange profiles
	</a>
	<div class="mt-7 flex flex-wrap items-end justify-between gap-4">
		{#if data.revisions.length > 1}
			<form method="GET" class="flex flex-wrap items-end gap-2">
				{#if contextQuery.has('scope')}<input
						type="hidden"
						name="scope"
						value={contextQuery.get('scope')}
					/>{/if}
				<label class="text-sm font-medium">
					Source revision
					<select class="form-input" name="revision">
						{#each data.revisions as item (item.revision)}
							<option value={item.revision} selected={item.revision === data.revision}>
								Revision {item.revision}
								({item.scenario?.effectiveDate ?? 'baseline'})
							</option>
						{/each}
					</select>
				</label>
				<button class="secondary-button">Open revision</button>
			</form>
		{:else}
			<p class="text-sm text-slate-600">Roster revision {data.revision} (baseline)</p>
		{/if}
		<a
			class="secondary-button"
			href={resolve(`/districts/[id]/exports/omission?revision=${data.revision}`, { id: data.id })}
		>
			Bulk omission test
		</a>
	</div>
	<form
		method="POST"
		action="?/export"
		use:enhance={submit}
		class="mt-4 flex flex-wrap items-start justify-between gap-3 rounded-xl border border-slate-200 bg-white p-5 sm:p-6"
	>
		<input type="hidden" name="revision" value={data.revision} />
		<div>
			<h2 class="text-lg font-semibold">Complete Bulk export</h2>
			<p class="mt-1 text-sm text-slate-600">
				Includes the full saved roster, including prior-year records.
			</p>
		</div>
		<button class="primary-button" disabled={submitting}>Create complete Bulk export</button>
	</form>
	{#if data.revision > 1}
		<form
			method="POST"
			action="?/delta"
			use:enhance={submit}
			class="mt-4 flex flex-wrap items-end justify-between gap-3 rounded-xl border border-slate-200 bg-white p-5 sm:p-6"
		>
			<input type="hidden" name="revision" value={data.revision} />
			<div>
				<h2 class="text-lg font-semibold">Delta export</h2>
				<p class="mt-1 text-sm text-slate-600">
					Send only net changes through revision {data.revision}. If nothing changed, the ZIP
					contains only the manifest.
				</p>
				<label class="mt-3 block text-sm font-medium">
					Receiver revision
					<select class="form-input" name="previousRevision">
						{#each data.revisions as item (item.revision)}
							{#if item.revision < data.revision}
								<option value={item.revision} selected={item.revision === data.revision - 1}>
									Revision {item.revision} ({item.scenario?.effectiveDate ?? 'baseline'})
								</option>
							{/if}
						{/each}
					</select>
				</label>
			</div>
			<button class="primary-button" disabled={submitting}>Create Delta export</button>
		</form>
	{/if}
	<details class="mt-4 rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
		<summary class="cursor-pointer font-semibold">Custom file-selection test</summary>
		<form method="POST" action="?/custom" use:enhance={submit} class="mt-4">
			<input type="hidden" name="revision" value={data.revision} />
			<div class="flex flex-wrap items-start justify-between gap-3">
				<p class="max-w-prose text-sm text-slate-600">
					Test a package with selected CSV files and their required dependencies. Unselected files
					may be absent.
				</p>
				<div class="flex gap-2">
					<button type="button" class="secondary-button" onclick={() => (requested = undefined)}>
						Select all
					</button>
					<button type="button" class="secondary-button" onclick={() => (requested = [])}>
						Clear all
					</button>
				</div>
			</div>
			<ul class="mt-4 divide-y divide-slate-200 border-y border-slate-200">
				<li class="flex items-center justify-between gap-3 py-3">
					<span class="font-mono text-sm">manifest.csv</span>
					<span class="text-sm text-slate-600">Always included</span>
				</li>
				{#each exportFiles as file (file)}
					{@const count = data.counts[file]}
					{@const dependents = requiredBy[file]}
					<li>
						<label class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-3">
							<span class="inline-flex items-center gap-3">
								<input
									type="checkbox"
									class="rounded border-slate-400 text-teal-800 focus:ring-teal-700"
									name="file"
									value={file}
									checked={included.has(file)}
									disabled={!count || dependents.length > 0 || file === 'roles'}
									onchange={(event) => toggle(file, event.currentTarget.checked)}
								/>
								<span class="font-mono text-sm">{file}.csv</span>
							</span>
							<span class="text-right text-sm text-slate-600">
								{#if !count}No records
								{:else if dependents.length}Required by {dependents
										.map((key) => `${key}.csv`)
										.join(', ')}
								{:else if file === 'roles'}Included with users.csv
								{:else}{count.toLocaleString()} rows
								{/if}
							</span>
						</label>
						{#if selected.includes(file) && (dependents.length > 0 || file === 'roles')}
							<input type="hidden" name="file" value={file} />
						{/if}
					</li>
				{/each}
			</ul>
			<button
				type="submit"
				class="primary-button mt-5"
				disabled={submitting || included.size === 0}
			>
				{submitting ? 'Creating ZIP…' : 'Create custom export'}
			</button>
		</form>
	</details>
{:else}
	<section class="mt-7 rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
		<h2 class="text-lg font-semibold">Generate the baseline roster</h2>
		<p class="mt-1 max-w-prose text-sm text-slate-600">
			Generate and save the roster from the current district settings. Future exports will use these
			same records.
		</p>
		<form
			class="mt-5"
			method="POST"
			action={page.url.searchParams.has('review')
				? '?/generate&review=' + encodeURIComponent(page.url.searchParams.get('review')!)
				: '?/generate'}
			use:enhance={generate}
		>
			<button class="primary-button" disabled={submitting}>
				{submitting ? 'Generating…' : 'Generate baseline'}
			</button>
			{#if phase}
				<button
					type="button"
					class="secondary-button"
					disabled={phase === 'Starting generation'}
					onclick={() => fetch(jobUrl, { method: 'POST' })}
				>
					Cancel generation
				</button>
				<p role="status">{phase}…</p>
			{/if}
		</form>
	</section>
{/if}

{#if data.exports.length}
	<section class="mt-7 rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
		<h2 class="text-lg font-semibold">Export history</h2>
		<ul class="mt-3 divide-y divide-slate-200">
			{#each data.exports as item (item.id)}
				{@const params = { id: data.id, exportId: item.id }}
				<li class="flex flex-wrap items-center justify-between gap-3 py-3">
					<div class="min-w-0">
						<a
							class="font-semibold break-all text-teal-800 hover:underline"
							href={resolve('/districts/[id]/exports/[exportId]', params)}
						>
							{item.filename}
						</a>
						<p class="mt-1 text-sm text-slate-600">
							<time datetime={item.createdAt}>
								{item.createdAt.slice(0, 19).replace('T', ' ')} UTC
							</time>
							<span aria-hidden="true"> · </span>
							{#if item.previousRevision}Delta from revision {item.previousRevision} to {item.revision}{:else}Roster
								revision {item.revision}{/if}
						</p>
					</div>
					<a
						class="secondary-button"
						href={resolve('/districts/[id]/exports/[exportId]/download', params)}
						download
					>
						Download ZIP
					</a>
					<SendExport
						destination={data.destination}
						attempts={data.attempts[item.id] ?? []}
						{params}
					/>
				</li>
			{/each}
		</ul>
	</section>
{/if}
