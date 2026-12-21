<script lang="ts">
	import { rosterLink } from '#lib/roster-navigation.js';
	import type { PageData } from './$types';
	type Browser = NonNullable<NonNullable<PageData['dashboard']>['browser']>;
	let { schedule, query }: { schedule: NonNullable<Browser['schedule']>; query: string } = $props();
</script>

{#each [{ label: 'District schedule', items: schedule.current }, { label: 'Enrollment history', items: schedule.history }] as group (group.label)}
	<section aria-label={group.label} class="grid gap-3">
		<h3 class="text-lg font-semibold">{group.label}</h3>
		{#each group.items as item (item.row.sourcedId)}
			{@const context = { schoolId: item.row.schoolSourcedId, status: item.status }}
			<div class="grid gap-2 rounded-xl border border-slate-200 bg-white p-4 text-sm wrap-anywhere">
				{#if item.conflict}<span class="font-semibold text-amber-800">
						Potential schedule conflict
					</span>{/if}
				<strong>Period {item.period || '—'} · {item.term || 'Term unknown'} · {item.school}</strong>
				<div class="flex flex-wrap gap-x-4 gap-y-2 text-teal-800">
					{#if item.courseId}<a
							class="hover:underline"
							href={rosterLink(query, {
								directory: 'courses',
								record: item.courseId,
								...context
							})}
						>
							Course · {item.course || item.courseId}
						</a>{/if}
					<a
						class="hover:underline"
						href={rosterLink(query, {
							directory: 'sections',
							record: item.row.classSourcedId,
							...context
						})}
					>
						Section · {item.section}
					</a>
					{#each item.teachers as teacher, i (i)}
						<a
							class="hover:underline"
							href={rosterLink(query, {
								directory: 'staff',
								record: teacher.id,
								...context
							})}
						>
							Teacher · {teacher.name}
						</a>
					{/each}
				</div>
				<p>
					<a
						class="text-teal-800 underline"
						href={rosterLink(query, {
							directory: 'enrollments',
							record: item.row.sourcedId,
							...context
						})}
					>
						{item.status} · {item.row.role}
					</a>
					· From {item.row.beginDate || 'unknown'} · Until {item.row.endDate || 'open'}
				</p>
			</div>
		{:else}
			<p class="text-sm text-slate-600">
				{group.label === 'District schedule'
					? 'No current assignments.'
					: 'No ended or upcoming assignments.'}
			</p>
		{/each}
	</section>
{/each}
