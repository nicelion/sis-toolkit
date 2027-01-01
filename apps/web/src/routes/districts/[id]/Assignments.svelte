<script lang="ts">
	import { rosterLink } from '#lib/roster-navigation.js';
	import { page } from '$app/state';
	import AssignmentFilters from './AssignmentFilters.svelte';
	import type { PageData } from './$types';
	type Browser = NonNullable<NonNullable<PageData['dashboard']>['browser']>;
	let { browser, query }: { browser: Browser; query: string } = $props();
	let { section, enrollment } = $derived(browser);
	let members = $derived(section?.members ?? (enrollment ? [{ ...enrollment, match: false }] : []));
</script>

{#if section}
	<div class="flex flex-wrap items-center justify-between gap-3">
		<h3 class="text-lg font-semibold">Section roster</h3>
		<a
			class="secondary-button"
			href={rosterLink(query, {
				directory: 'enrollments',
				sectionId: section.row.sourcedId,
				schoolId: section.row.schoolSourcedId
			})}
		>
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
		<a
			class="text-teal-800 underline"
			href={rosterLink(query, { directory: 'sections', record: enrollment.row.classSourcedId })}
		>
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
								href={rosterLink(query, {
									directory: role === 'student' ? 'students' : 'staff',
									record: item.row.userSourcedId
								})}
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
									href={rosterLink(query, { directory: 'enrollments', record: item.row.sourcedId })}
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
