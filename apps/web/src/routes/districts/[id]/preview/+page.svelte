<script lang="ts">
	import { offeringField } from '#lib/offering-plan.js';
	import { SvelteMap } from 'svelte/reactivity';
	import { resolve } from '$app/paths';
	import type { PageProps } from './$types';
	import { enhance } from '$app/forms';
	let selected = $state<string[]>([]);
	let { data, form }: PageProps = $props();
	let plan = $derived(data.result.valid ? data.result.data : undefined);
	let index = $state(0);
	let view = $state('Summary');
	let school = $derived(plan?.settings.schools[index]);
	let population = $derived(plan?.populations[index]);
	let schedule = $derived(plan?.schedules[index]);
	let start = $state(0);
	let sections = $derived.by(() => {
		if (!school || !schedule) return [];
		const teams = new SvelteMap<string, string[]>();
		for (const a of school.teachingAssignments ?? []) {
			const key = a.courseIndex + '-' + a.sectionIndex;
			const assignment =
				'Teacher ' +
				(a.teacherIndex + 1) +
				' · ' +
				a.responsibility +
				' ' +
				(a.beginDate ?? '') +
				(a.endDate ? ' until ' + a.endDate : '');
			teams.set(key, [...(teams.get(key) ?? []), assignment]);
		}
		const { teachers, students, periods } = schedule;
		return school.courses.flatMap((course, c) =>
			students[c].map((members, s) => {
				const lead = teachers[c][s];
				return {
					label: course.title + ' · ' + (s + 1),
					members,
					terms: course.terms?.join(', '),
					period: course.sectionPeriods?.[s] ?? periods[c][s],
					team:
						teams.get(c + '-' + s)?.join(', ') ??
						(lead === undefined ? 'Unassigned' : 'Teacher ' + (lead + 1))
				};
			})
		);
	});
	let placements = $derived.by(() => {
		const rows = population?.studentGrades.map(() => [] as string[]) ?? [];
		for (const section of sections)
			for (const member of section.members) rows[member]?.push(section.label);
		return rows;
	});
	function editor(path?: string, courseId?: number) {
		const match = path?.match(/^schools\[(\d+)\]/);
		const visit = path?.match(/^visitingStudents\[(\d+)\]/);
		const shared = path?.match(/^sharedTeachers\[(\d+)\]/);
		const position = visit
			? data.schools.findIndex((s) => s.settingsId === data.visits?.[Number(visit[1])])
			: match
				? Number(match[1])
				: shared
					? data.schools.findIndex((s) => s.course)
					: -1;
		const target = data.schools[position];
		if (!target?.id) return undefined;
		const course = path?.match(/courses\[(\d+)\]/);
		const c = course ? Number(course[1]) : -1;
		const key = target.course ? (courseId ?? target.courseIds?.[c]) : c;
		let field = target.course ? 'scheduling' : 'periodsPerDay';
		if (visit) field = 'visitingStudents-' + visit[1];
		else if (shared) field = 'sharedTeachers-' + shared[1];
		else if (course && key !== undefined)
			field =
				(target.course ? offeringField(path) : path?.endsWith('.sections') ? 'sections' : 'title') +
				'-' +
				key;
		else if (target.course && path?.includes('teacherWorkload')) field = 'maxPeriodsPerDay';
		else if (path?.endsWith('maxClassSize')) field = 'maxClassSize';
		else if (!target.course && path?.includes('.')) field = path.split('.').at(-1)!;
		return { schoolId: target.id, field };
	}
</script>

<svelte:head><title>Preview roster | {data.name}</title></svelte:head>
<a
	class="font-semibold text-teal-800 hover:underline"
	href={resolve('/districts/[id]', { id: data.id })}
>
	← {data.name}
</a>
<div class="my-5 flex flex-wrap items-center justify-between gap-3">
	<h1 class="text-3xl font-bold tracking-tight">Preview roster</h1>
	{#if plan}<a
			class="primary-button"
			href={resolve(`/districts/[id]/exports?review=${plan.revisionId}`, { id: data.id })}
		>
			Continue to exports →
		</a>{/if}
</div>
{#each data.result.diagnostics as d, i (i)}
	{@const link = editor(d.path, d.courseSettingsId)}
	<div
		class="mb-3 rounded-lg border bg-white p-4 text-sm"
		class:text-red-900={d.severity === 'error'}
		class:text-amber-900={d.severity === 'warning'}
	>
		<strong>
			{d.severity === 'error' ? 'Error' : d.code.startsWith('unchecked_') ? 'Unchecked' : 'Warning'}
		</strong>
		· {d.message}
		<a
			class="font-semibold underline"
			href={link
				? resolve(`/districts/[id]/schools/[schoolId]#${link.field}`, {
						id: data.id,
						schoolId: link.schoolId
					})
				: resolve('/districts/[id]?settings', { id: data.id })}
		>
			Edit {d.path ?? 'settings'}
		</a>
	</div>
{/each}
{#if plan && school && population && schedule}
	<section
		aria-label="Plan totals"
		class="grid grid-cols-2 gap-4 rounded-xl bg-teal-950 p-5 text-sm text-teal-100 sm:grid-cols-4"
	>
		{#each [[plan.counts.students, 'students'], [plan.counts.teachers, 'teachers'], [plan.counts.sections, 'sections'], [plan.counts.studentEnrollments, 'student enrollments']] as [count, label] (label)}
			<p><strong class="block text-2xl text-white">{count}</strong> {label}</p>
		{/each}
	</section>
	<p class="my-4 text-sm text-slate-600">
		<b>Information</b> · Plan {plan.revisionId.slice(0, 12)} · Student and teacher numbers are local to
		each school. Names and IDs are assigned at generation.
	</p>
	<form
		method="POST"
		class="mb-4 flex flex-wrap items-end gap-4 rounded-xl border border-slate-200 bg-white p-4 text-sm"
		use:enhance={() =>
			async ({ result, update }) => {
				if (result.type === 'success') selected = [];
				await update({ reset: false });
			}}
	>
		<input type="hidden" name="revision" value={plan.revisionId} />
		{#each selected as lock (lock)}<input type="hidden" name="locks" value={lock} />{/each}
		<div class="grow">
			<h2 class="font-semibold">Reroll choices</h2>
			<p class="my-1 text-slate-600">
				Select schedules to lock in Students. Saving updates the district settings without creating
				records.
			</p>
			<div class="flex flex-wrap gap-3 font-medium text-teal-800">
				<span>Names seed {plan.config.seeds?.names ?? plan.settings.seed}</span>
				<span>Placements seed {plan.config.seeds?.placements ?? plan.settings.seed}</span>
				<span>Staffing seed {plan.config.seeds?.staffing ?? plan.settings.seed}</span>
			</div>
		</div>
		<label>
			Reroll only<select name="kind" class="form-input">
				<option value="placements">Placements</option><option value="names">Names</option><option
					value="staffing"
				>
					Staffing
				</option>
			</select>
		</label>
		<button class="secondary-button">
			Save reroll{selected.length ? ' · ' + selected.length + ' locks' : ''}
		</button>
		{#if form?.error}<p class="w-full text-red-800" role="alert">{form.error}</p>
		{:else if form?.message}<p class="w-full text-teal-800" role="status">{form.message}</p>{/if}
	</form>
	<section class="rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
		<div class="mb-5 flex flex-wrap items-end justify-between gap-3">
			<label class="min-w-0 text-sm font-semibold">
				School<select class="form-input" bind:value={index} onchange={() => (start = 0)}>
					{#each plan.settings.schools as s, i (i)}<option value={i}>{s.name}</option>{/each}
				</select>
			</label>
			<div class="flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1">
				{#each ['Summary', 'Students', 'Courses', 'Staffing', 'Timetable'] as tab (tab)}
					<button
						class="rounded-md px-3 py-2 text-sm font-semibold aria-pressed:bg-teal-800 aria-pressed:text-white"
						aria-pressed={tab === view}
						onclick={() => (view = tab)}
					>
						{tab}
					</button>
				{/each}
			</div>
		</div>
		<div class="overflow-x-auto">
			<table class="w-full text-left text-sm" aria-label={view}>
				{#if view === 'Summary'}
					<thead><tr><th>Grade</th><th>Primary students</th><th>Population source</th></tr></thead>
					<tbody>
						{#each population.totals as total (total.grade)}
							<tr>
								<th>{total.grade}</th><td>{total.students}</td><td>
									{total.contributions
										.map(
											(a) => school?.courses.find((c) => c.settingsId === a.courseSettingsId)?.title
										)
										.join(', ') || (school.population ? 'Cohorts' : 'Student count')}
								</td>
							</tr>
						{/each}
					</tbody>
				{:else if view === 'Students'}
					<thead>
						<tr><th>Student</th><th>Grade</th><th>Courses and sections</th><th>Schedule</th></tr>
					</thead>
					<tbody>
						{#each population.studentGrades.slice(start, start + 25) as grade, i (start + i)}
							<tr>
								<th>Student {start + i + 1}</th><td>{grade}</td><td>
									{placements[start + i].join(', ') || 'No placements'}
								</td><td>
									{#if plan.config.schools?.[index].placementLocks?.some((l) => l.index === start + i)}
										Locked
										<form method="POST" use:enhance>
											<input type="hidden" name="revision" value={plan.revisionId} />
											<button
												name="unlock"
												value={school.settingsId + '/' + (start + i)}
												class="text-teal-800 underline"
											>
												Unlock
											</button>
										</form>
									{:else}
										{@const token = school.settingsId + '/' + (start + i)}
										<label>
											<input
												type="checkbox"
												checked={selected.includes(token)}
												onchange={(event) =>
													(selected = event.currentTarget.checked
														? [...selected, token]
														: selected.filter((t) => t !== token))}
												aria-label={'Lock student ' + (start + i + 1)}
											/> Lock
										</label>
									{/if}
								</td>
							</tr>
						{/each}
					</tbody>
				{:else if view === 'Courses'}
					<thead>
						<tr>
							<th>Course</th><th>Eligible grades</th><th>Sections</th><th>Students per section</th>
						</tr>
					</thead>
					<tbody>
						{#each school.courses as course, c (c)}
							<tr>
								<th>{course.title}</th><td>{course.grades?.join(', ') ?? 'All'}</td><td>
									{course.sections}
								</td><td>{schedule.students[c].map((m) => m.length).join(' · ')}</td>
							</tr>
						{/each}
					</tbody>
				{:else}
					<thead>
						<tr>
							<th>Section</th>{#if view === 'Timetable'}<th>Period</th><th>Terms</th>{:else}<th>
									Students
								</th>{/if}<th>Teaching team</th>
						</tr>
					</thead>
					<tbody>
						{#each sections as section, i (i)}
							<tr>
								<th>{section.label}</th>{#if view === 'Timetable'}<td>
										{section.period || 'Unscheduled'}
									</td><td>{section.terms || '—'}</td>{:else}<td>
										{section.members.length}
									</td>{/if}<td>{section.team}</td>
							</tr>
						{/each}
					</tbody>
				{/if}
			</table>
		</div>
		{#if view === 'Students' && placements.length > 25}
			<div class="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm">
				<button
					class="secondary-button disabled:opacity-50"
					disabled={!start}
					onclick={() => (start -= 25)}
				>
					Previous
				</button>
				{start + 1}–{Math.min(start + 25, placements.length)} of {placements.length}
				<button
					class="secondary-button disabled:opacity-50"
					disabled={start + 25 >= placements.length}
					onclick={() => (start += 25)}
				>
					Next
				</button>
			</div>
		{/if}
	</section>
{/if}

<style>
	th,
	td {
		padding: 0.8rem;
		border-bottom: 1px solid #e2e8f0;
	}
	thead {
		background: #f8fafc;
		color: #475569;
	}
	tbody tr:hover {
		background: #f0fdfa;
	}
</style>
