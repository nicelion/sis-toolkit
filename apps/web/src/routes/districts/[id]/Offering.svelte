<script lang="ts">
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import type { PageData } from './$types';
	type Browser = NonNullable<NonNullable<PageData['dashboard']>['browser']>;
	let { browser, query }: { browser: Browser; query: string } = $props();
	let { course, section } = $derived(browser);
	function link(directory: string, id: string) {
		return resolve(
			`/districts/[id]?${query}&directory=${directory}&record=${encodeURIComponent(id)}`,
			{ id: page.params.id! }
		);
	}
</script>

{#if course}
	<h2 class="text-2xl font-bold wrap-anywhere">{course.row.title}</h2>
	<div class="grid gap-2 rounded-xl border border-slate-200 bg-white p-5 text-sm wrap-anywhere">
		<p>School · {course.school}</p>
		<p>Grades · {course.row.grades?.join(', ') || '—'}</p>
		<p>sourcedId · <code>{course.row.sourcedId}</code></p>
	</div>
	<h3 class="text-lg font-semibold">Sections ({course.sections.length})</h3>
	<ul aria-label="Course sections" class="grid gap-3">
		{#each course.sections as item (item.sourcedId)}
			<li>
				<a
					class="grid gap-1 rounded-xl border border-slate-200 bg-white p-4 wrap-anywhere hover:border-teal-700"
					href={link('sections', item.sourcedId)}
				>
					<span class="font-semibold text-teal-800">{item.title}</span>
					<span class="text-sm text-slate-600">
						Periods · {item.periods?.join(', ') || '—'} · {item.location || 'Room unknown'}
					</span>
					<code class="text-xs">{item.sourcedId}</code>
				</a>
			</li>
		{:else}
			<li>No sections for this course.</li>
		{/each}
	</ul>
{:else if section}
	<h2 class="text-2xl font-bold wrap-anywhere">{section.row.title}</h2>
	<div class="grid gap-2 rounded-xl border border-slate-200 bg-white p-5 text-sm wrap-anywhere">
		<p>School · {section.school}</p>
		<p>
			Course · <a
				class="font-semibold text-teal-800 hover:underline"
				href={link('courses', section.row.courseSourcedId)}
			>
				{section.course}
			</a>
		</p>
		<p>Grades · {section.row.grades?.join(', ') || '—'}</p>
		<p>Terms · {section.terms.join(', ') || '—'}</p>
		<p>Periods · {section.row.periods?.join(', ') || '—'}</p>
		<p>Room · {section.row.location || '—'}</p>
		{#if section.capacity !== undefined}<p>Capacity · {section.capacity}</p>{/if}
		<p>sourcedId · <code>{section.row.sourcedId}</code></p>
	</div>
{/if}
