<script lang="ts">
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import type { PageData } from './$types';
	type Browser = NonNullable<NonNullable<PageData['dashboard']>['browser']>;
	let { schedule, query }: { schedule: NonNullable<Browser['schedule']>; query: string } = $props();
	function link(directory: string, id: string, status = 'Current') {
		const flag = status === 'Current' ? '' : '&' + status.toLowerCase() + '=on';
		return resolve(
			`/districts/[id]?${query}&directory=${directory}&record=${encodeURIComponent(id)}${flag}`,
			{ id: page.params.id! }
		);
	}
</script>

{#each [{ label: 'District schedule', items: schedule.current }, { label: 'Enrollment history', items: schedule.history }] as group (group.label)}
	<section aria-label={group.label} class="grid gap-3">
		<h3 class="text-lg font-semibold">{group.label}</h3>
		{#each group.items as item (item.row.sourcedId)}
			<div class="grid gap-2 rounded-xl border border-slate-200 bg-white p-4 text-sm wrap-anywhere">
				{#if item.conflict}<span class="font-semibold text-amber-800">
						Potential schedule conflict
					</span>{/if}
				<strong>Period {item.period || '—'} · {item.term || 'Term unknown'} · {item.school}</strong>
				<div class="flex flex-wrap gap-x-4 gap-y-2 text-teal-800">
					{#if item.courseId}<a class="hover:underline" href={link('courses', item.courseId)}>
							Course · {item.course || item.courseId}
						</a>{/if}
					<a class="hover:underline" href={link('sections', item.row.classSourcedId, item.status)}>
						Section · {item.section}
					</a>
					{#each item.teachers as teacher, i (i)}
						<a class="hover:underline" href={link('staff', teacher.id)}>Teacher · {teacher.name}</a>
					{/each}
				</div>
				<p>
					<a
						class="text-teal-800 underline"
						href={link('enrollments', item.row.sourcedId, item.status)}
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
