<script lang="ts">
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { SvelteURLSearchParams } from 'svelte/reactivity';
	import AssignmentFilters from './AssignmentFilters.svelte';
	import type { PageData } from './$types';
	type Browser = NonNullable<NonNullable<PageData['dashboard']>['browser']>;
	let { browser, query }: { browser: Browser; query: string } = $props();
	let { section, enrollment } = $derived(browser);
	let members = $derived(section?.members ?? (enrollment ? [{ ...enrollment, match: false }] : []));
	function link(directory: string, id: string, key = 'record') {
		const next = new SvelteURLSearchParams(query);
		next.set('directory', directory);
		next.set(key, id);
		if (directory === 'sections' || directory === 'enrollments') {
			for (const flag of ['ended', 'upcoming'])
				if (page.url.searchParams.has(flag)) next.set(flag, 'on');
		}
		return resolve(`/districts/[id]?${next}`, { id: page.params.id! });
	}
</script>

{#if section}
	<div class="flex flex-wrap items-center justify-between gap-3">
		<h3 class="text-lg font-semibold">Section roster</h3>
		<a class="secondary-button" href={link('enrollments', section.row.sourcedId, 'sectionId')}>
			View {members.length} assignments
		</a>
	</div>
	{#key page.url.href}
		<form class="flex flex-wrap items-end gap-4">
			{#each page.url.searchParams as [key, value] (key)}
				{#if key !== 'ended' && key !== 'upcoming'}
					<input type="hidden" name={key} {value} />
				{/if}
			{/each}
			<AssignmentFilters />
			<button class="primary-button">Apply</button>
		</form>
	{/key}
{:else if enrollment}
	<h2 class="text-2xl font-bold">Class enrollment</h2>
	<p>
		{enrollment.school} · {enrollment.course} ·
		<a class="text-teal-800 underline" href={link('sections', enrollment.row.classSourcedId)}>
			{enrollment.section}
		</a>
	</p>
	<p>sourcedId · <code>{enrollment.row.sourcedId}</code></p>
{/if}
{#each [...new Set(members.map((item) => item.row.role))].sort((a, b) => Number(b === 'teacher') - Number(a === 'teacher')) as role (role)}
	{@const group = members.filter((item) => item.row.role === role)}
	{#if section}<h4 class="font-semibold">
			{role === 'teacher' ? 'Teachers' : role === 'student' ? 'Students' : role} ({group.length})
		</h4>{/if}
	<div class="overflow-x-auto rounded-xl border border-slate-200 bg-white">
		<table class="w-full text-left text-sm">
			<thead class="bg-slate-100">
				<tr>
					{#each ['Name', 'Email', role === 'teacher' ? 'Primary' : 'Grade', 'Start', 'End', 'Status', 'Role'] as heading (heading)}
						<th class="p-3">{heading}</th>
					{/each}
				</tr>
			</thead>
			<tbody>
				{#each group as item (item.row.sourcedId)}
					<tr class="border-t border-slate-100">
						<td class="p-3">
							<a
								class="font-semibold text-teal-800 hover:underline"
								href={link(role === 'student' ? 'students' : 'staff', item.row.userSourcedId)}
							>
								{#if item.match}<mark>{item.name}</mark>{:else}{item.name}{/if}
							</a>
						</td>
						<td class="p-3">{item.email || '—'}</td>
						<td class="p-3">
							{role === 'teacher' ? (item.row.primary ? 'Yes' : 'No') : item.grade || '—'}
						</td>
						<td class="p-3">{item.row.beginDate || '—'}</td>
						<td class="p-3">{item.row.endDate || '—'}</td>
						<td class="p-3">{item.status}</td>
						<td class="p-3">
							{#if section}<a
									class="text-teal-800 underline"
									href={link('enrollments', item.row.sourcedId)}
								>
									{role}
								</a>{:else}{role}{/if}
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
{:else}
	<p>No assignments for the selected dates.</p>
{/each}
