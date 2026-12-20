<script lang="ts">
	import AssignmentFilters from './AssignmentFilters.svelte';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { SvelteURLSearchParams } from 'svelte/reactivity';
	import type { PageData } from './$types';
	type Browser = NonNullable<NonNullable<PageData['dashboard']>['browser']>;
	let {
		directory: d,
		label,
		query,
		schools
	}: {
		directory: NonNullable<Browser['directory']>;
		label: string;
		query: string;
		schools: Browser['schools'];
	} = $props();
	let params = $derived(page.url.searchParams);
	function link(values: Record<string, string>, csv = false) {
		const next = new SvelteURLSearchParams(params.toString());
		for (const [key, value] of new SvelteURLSearchParams(query)) next.set(key, value);
		for (const [key, value] of Object.entries(values)) next.set(key, value);
		if (csv) return resolve(`/districts/[id]/directory.csv?${next}`, { id: page.params.id! });
		return resolve(`/districts/[id]?${next}`, { id: page.params.id! });
	}
	function related(target: Record<string, string>) {
		const next = new SvelteURLSearchParams(query);
		for (const [key, value] of Object.entries(target)) next.set(key, value);
		if (['sections', 'enrollments'].includes(target.directory)) {
			for (const key of ['ended', 'upcoming']) if (params.has(key)) next.set(key, 'on');
		}
		return resolve(`/districts/[id]?${next}`, { id: page.params.id! });
	}
</script>

{#if d.empty && params.get('directory') !== 'enrollments'}
	<p>No {label.toLowerCase()} in this roster for the selected scope and date.</p>
{:else}
	{#key page.url.href}
		<form
			class="grid items-end gap-4 rounded-xl border border-slate-200 bg-white p-4 text-sm font-semibold sm:grid-cols-2 lg:grid-cols-3"
		>
			{#each new SvelteURLSearchParams(query) as [key, value] (key)}
				<input type="hidden" name={key} {value} />
			{/each}
			<input type="hidden" name="directory" value={params.get('directory')} />
			<input type="hidden" name="sort" value={d.sort} />
			<input type="hidden" name="order" value={d.descending ? 'desc' : 'asc'} />
			<label>
				Search {label.toLowerCase()}<input
					class="form-input"
					name="q"
					value={params.get('q') ?? ''}
					type="search"
				/>
			</label>
			{#if ['sections', 'enrollments'].includes(params.get('directory') ?? '')}
				<AssignmentFilters />
			{/if}
			{#if params.has('sectionId')}
				<input type="hidden" name="sectionId" value={params.get('sectionId')} />
				<a class="text-teal-800 underline" href={related({ directory: 'enrollments' })}>
					Clear section filter ({params.get('sectionId')})
				</a>
			{/if}
			{#if !params.get('scope')}
				<label>
					School<select class="form-input" name="school">
						<option value="">All schools</option>
						{#each schools as school (school.sourcedId)}
							<option value={school.sourcedId} selected={school.sourcedId === params.get('school')}>
								{school.name}
							</option>
						{/each}
					</select>
				</label>
			{/if}
			{#each d.filters as filter (filter.key)}
				<label>
					{filter.key[0].toUpperCase() + filter.key.slice(1)}<select
						name={filter.key}
						class="form-input"
					>
						<option value="">All</option>
						{#each filter.options as option (option)}
							<option selected={option === filter.selected}>{option}</option>
						{/each}
					</select>
				</label>
			{/each}
			<label class="flex items-center gap-2 py-2">
				<input type="checkbox" name="technical" checked={params.has('technical')} /> Technical columns
			</label>
			<button class="primary-button">Apply</button>
		</form>
	{/key}
	{#if d.empty}
		<p>No assignments for this scope and date. Try including ended or upcoming assignments.</p>
	{:else if !d.total}
		<p>No matches. Try changing your search or filters.</p>
	{:else}
		<div class="overflow-x-auto rounded-xl border border-slate-200 bg-white">
			<table class="w-full text-left text-sm">
				<thead class="bg-slate-100">
					<tr>
						{#each d.columns as key (key)}
							<th
								class="p-3"
								aria-sort={d.sort === key ? (d.descending ? 'descending' : 'ascending') : 'none'}
							>
								<a
									href={link({
										sort: key,
										order: key === d.sort && !d.descending ? 'desc' : 'asc',
										page: '1'
									})}
								>
									{key}
									<span aria-hidden="true">{key === d.sort ? (d.descending ? '↓' : '↑') : ''}</span>
								</a>
							</th>
						{/each}
					</tr>
				</thead>
				<tbody>
					{#each d.rows as row (row.id)}
						<tr class="border-t border-slate-100 hover:bg-slate-50">
							{#each d.columns as key, i (key)}
								{@const target = row.links?.[key]}<td class="p-3 wrap-anywhere">
									{#if target}
										<a class="font-semibold text-teal-800 hover:underline" href={related(target)}>
											{row.values[key]}
										</a>
									{:else if i === 0}
										<a
											class="font-semibold text-teal-800 hover:underline"
											href={link({ record: row.id })}
										>
											{row.values[key] || row.id}
										</a>
									{:else}
										{row.values[key] || '—'}
									{/if}
								</td>
							{/each}
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
		<nav aria-label="Pagination" class="flex flex-wrap items-center gap-4 text-sm">
			<span>{d.total} results</span>
			<a class="secondary-button" href={link({}, true)} download> Download CSV (all pages) </a>
			{#if d.page > 1}<a class="secondary-button" href={link({ page: String(d.page - 1) })}>
					Previous
				</a>{/if}
			<span>Page {d.page} of {d.pages}</span>
			{#if d.page < d.pages}<a class="secondary-button" href={link({ page: String(d.page + 1) })}>
					Next
				</a>{/if}
		</nav>
	{/if}
{/if}
