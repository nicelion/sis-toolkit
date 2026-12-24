<script lang="ts">
	import SendExport from '#lib/SendExport.svelte';
	import { resolve } from '$app/paths';
	import { createTable, tableFeatures } from '@tanstack/svelte-table';
	import { SvelteURLSearchParams } from 'svelte/reactivity';
	import BulkOmissionDetails from '#lib/BulkOmissionDetails.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const features = tableFeatures({});
	let columns = $derived(
		data.headers.map((header, index) => ({
			id: header,
			header,
			accessorFn: (row: string[]) => row[index]
		}))
	);
	const table = createTable({
		features,
		get columns() {
			return columns;
		},
		get data() {
			return data.rows;
		}
	});

	function previewRoute(
		file: string,
		page = 1,
		search = ''
	): `/districts/[id]/exports/[exportId]?${string}` {
		const params = new SvelteURLSearchParams({ file });
		if (page > 1) params.set('page', String(page));
		if (search) params.set('q', search);
		return `/districts/[id]/exports/[exportId]?${params}`;
	}
</script>

<svelte:head><title>Export preview | OneRoster</title></svelte:head>

<a
	class="text-sm font-semibold text-teal-800 hover:underline"
	href={resolve(`/districts/[id]/exports?revision=${data.archive.revision}`, {
		id: data.params.id
	})}
>
	← Roster exports
</a>
<div class="mt-4 flex flex-wrap items-start justify-between gap-4">
	<div class="min-w-0">
		<h1 class="text-3xl font-bold tracking-tight text-slate-950 sm:text-4xl">Export preview</h1>
		<p class="mt-2 font-mono text-sm break-all text-slate-600">{data.archive.filename}</p>
	</div>
	<div class="flex flex-wrap gap-2">
		<a
			class="secondary-button"
			href={resolve('/districts/[id]/exports/[exportId]/receiver-results', data.params)}
		>
			Receiver results
		</a>
		<a
			class="primary-button"
			href={resolve('/districts/[id]/exports/[exportId]/download', data.params)}
			download
		>
			Download ZIP
		</a>
		{#key data.params.exportId}<SendExport
				destination={data.destination}
				attempts={data.attempts}
				params={data.params}
			/>{/key}
	</div>
</div>

{#if data.archive.previousRevision}
	<p class="mt-2 text-sm text-slate-600">
		Delta from revision {data.archive.previousRevision} to {data.archive.revision}
	</p>
{/if}

{#if data.archive.omission}
	<section class="mt-7 rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
		<h2 class="text-lg font-semibold">Bulk omission test</h2>
		<p class="text-sm text-slate-600">Roster revision {data.archive.revision}</p>
		<BulkOmissionDetails details={data.archive.omission} />
	</section>
{/if}

<div class="mt-7 grid min-w-0 items-start gap-4 md:grid-cols-[12rem_minmax(0,1fr)]">
	<nav class="rounded-xl border border-slate-200 bg-white p-2" aria-label="Export files">
		{#each data.files as file (file.name)}
			<a
				href={resolve(previewRoute(file.name), data.params)}
				aria-current={data.file === file.name ? 'page' : undefined}
				class="flex flex-wrap items-center justify-between gap-x-2 rounded-lg px-3 py-2 font-mono text-xs hover:bg-slate-100"
				class:bg-teal-50={data.file === file.name}
				class:font-semibold={data.file === file.name}
			>
				{file.name}
				<span class="font-sans text-slate-600 tabular-nums">{file.rowCount.toLocaleString()}</span>
			</a>
		{/each}
	</nav>

	<section class="min-w-0 rounded-xl border border-slate-200 bg-white" aria-labelledby="file-name">
		<div class="flex flex-wrap items-end justify-between gap-3 p-4">
			<h2 class="min-w-0 font-mono text-lg font-semibold break-all" id="file-name">{data.file}</h2>
			<form
				method="GET"
				action={resolve('/districts/[id]/exports/[exportId]', data.params)}
				class="flex flex-wrap items-end gap-2"
			>
				<input type="hidden" name="file" value={data.file} />
				<label class="text-sm font-medium">
					Search rows
					<input type="search" class="form-input" name="q" value={data.search} maxlength="200" />
				</label>
				<button class="secondary-button" type="submit">Search</button>
				{#if data.search}<a
						class="secondary-button"
						href={resolve(previewRoute(data.file), data.params)}
					>
						Clear
					</a>{/if}
			</form>
		</div>
		<!-- svelte-ignore a11y_no_noninteractive_tabindex (Keyboard users need to scroll wide tables.) -->
		<div
			class="max-h-[32rem] overflow-auto border-y border-slate-200"
			role="region"
			aria-labelledby="file-name"
			tabindex="0"
		>
			<table class="w-full text-left text-sm">
				<thead class="sticky top-0 bg-slate-100 font-mono text-xs text-slate-700">
					{#each table.getHeaderGroups() as group (group.id)}
						<tr>
							{#each group.headers as header (header.id)}
								<th scope="col" class="border-b border-slate-200 px-3 py-2 whitespace-nowrap">
									{header.column.id}
								</th>
							{/each}
						</tr>
					{/each}
				</thead>
				<tbody class="divide-y divide-slate-200">
					{#each table.getRowModel().rows as row (row.id)}
						<tr class="even:bg-slate-50">
							{#each row.getAllCells() as cell (cell.id)}
								<td class="max-w-80 px-3 py-2 align-top break-words whitespace-pre-wrap">
									{cell.getValue()}
								</td>
							{/each}
						</tr>
					{:else}
						<tr>
							<td class="px-3 py-5 text-slate-600" colspan={data.headers.length}>
								No matching rows.
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
		<div class="flex flex-wrap items-center justify-between gap-3 p-4">
			<p class="text-sm text-slate-600" aria-live="polite">
				{#if data.matching}
					Rows {((data.page - 1) * data.pageSize + 1).toLocaleString()}–{(
						(data.page - 1) * data.pageSize +
						data.rows.length
					).toLocaleString()} of {data.matching.toLocaleString()}
				{:else}0 rows{/if}
				{#if data.search}
					· {data.rowCount.toLocaleString()} total{/if}
			</p>
			<nav class="flex gap-2" aria-label="CSV pages">
				{#if data.page > 1}
					<a
						class="secondary-button"
						href={resolve(previewRoute(data.file, data.page - 1, data.search), data.params)}
					>
						Previous
					</a>
				{/if}
				{#if data.page < data.pageCount}
					<a
						class="secondary-button"
						href={resolve(previewRoute(data.file, data.page + 1, data.search), data.params)}
					>
						Next
					</a>
				{/if}
			</nav>
		</div>
	</section>
</div>
