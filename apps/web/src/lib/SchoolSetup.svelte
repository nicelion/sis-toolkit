<script lang="ts">
	import { resolveConfig } from '@nicelion/oneroster-generator';
	import {
		defaultSetup,
		rosterCounts,
		schoolConfig,
		expandTemplate,
		presets,
		type SchoolProfile,
		type SchoolSetup
	} from './district-profile';
	let {
		school,
		index,
		setup,
		view,
		counts
	}: {
		school: SchoolProfile<string>;
		index: number;
		setup: SchoolSetup;
		view: string;
		counts?: { students: number; classes: number };
	} = $props();
	const labels = {
		elementary: 'Elementary',
		middle: 'Middle',
		high: 'High',
		k8: 'K–8',
		k12: 'K–12',
		custom: 'Custom'
	};
	let field = $derived('school.' + index + '.');
	let expanded = $derived(expandTemplate(school, index));
	let grades = $derived(expanded.valid ? expanded.data.resolved : []);
	let replacing = $state(false);
	let reset = $state(false);
	const sizeKeys = ['studentsPerSchool', 'teachersPerSchool', 'adminsPerSchool'] as const;
	let inherited = $derived({ ...defaultSetup(), mode: setup.mode, template: setup.template });
	let impact = $derived.by(() => {
		if (!reset || setup.mode !== 'course') return;
		const result = resolveConfig({
			schools: [
				schoolConfig({ ...school, offerings: undefined, setup: inherited }, index, false, true)
			]
		});
		return result.valid ? result.data.schools[0].counts : undefined;
	});
	function selectSource(grade: string, subject: string) {
		const offering = grades
			.find((g) => g.grade === grade)
			?.offerings.find((o) => o.subject === subject);
		if (offering)
			setup.sources[grade] = {
				subject,
				sections: offering.sections.value,
				seats: offering.sectionSize?.value
			};
		else delete setup.sources[grade];
	}
</script>

<div class="mt-4 grid gap-3 text-sm font-medium sm:grid-cols-2">
	<label>
		Generation mode
		<select
			class="form-input"
			name={field + 'mode'}
			onchange={() => (reset = false)}
			bind:value={setup.mode}
		>
			<option value="student">Student-driven</option>
			<option value="course">Course-driven</option>
		</select>
	</label>
	<label>
		School template
		<select
			class="form-input"
			name={field + 'template'}
			disabled={!!school.offerings}
			value={setup.template}
			onchange={(event) => {
				const selected = presets.find((p) => p.template === event.currentTarget.value)!;
				setup.template = selected.template;
				if (selected.grades.length) school.grades = [...selected.grades];
			}}
		>
			{#each presets as preset (preset.template)}<option value={preset.template}>
					{labels[preset.template]}
				</option>{/each}
		</select>
	</label>
</div>
<p class="mt-2 text-sm text-slate-600">
	{setup.mode === 'student'
		? 'Distribute the student total across the selected grades.'
		: 'Classrooms and courses determine enrollment. The generator assigns teachers.'}
</p>
{#if school.offerings}
	<input type="hidden" name={field + 'template'} value={setup.template} />
	{#if setup.mode === 'course'}
		<div class="mt-3 space-y-2 rounded-lg bg-teal-50 p-3 text-sm text-teal-950">
			<p>
				School details controls this course list and its population sources. Replacing it restores
				template defaults on save.
			</p>
			{#if reset}
				<p>{counts?.students ?? '—'} → {impact?.students ?? '—'} students</p>
				<p>{counts?.classes ?? '—'} → {impact?.classes ?? '—'} classes</p>
				<button
					class="primary-button"
					type="button"
					onclick={() => {
						school.offerings = undefined;
						school.setup = inherited;
						replacing = true;
						reset = false;
					}}
				>
					Replace offerings
				</button>
				<button class="secondary-button" type="button" onclick={() => (reset = false)}>
					Keep offerings
				</button>
			{:else}
				<button type="button" class="secondary-button" onclick={() => (reset = true)}>
					Preview template replacement
				</button>
			{/if}
		</div>
	{/if}
{/if}
{#if replacing}<input type="hidden" name={field + 'replaceOfferings'} value="yes" />{/if}
{#if setup.mode === 'student' && view !== 'Quick'}
	<div class="mt-3 space-y-2 rounded-lg border border-slate-200 bg-white p-3 text-sm">
		<p class="font-medium">School roster sizes</p>
		<p class="text-slate-600">
			The school supplies student, teacher and administrator counts. Edit them below or restore the
			setup defaults.
		</p>
		{#if reset}
			{#each sizeKeys as key (key)}
				<p>
					{school.counts[key]} → {rosterCounts[key].defaultValue}
					{rosterCounts[key].label.toLowerCase()}
				</p>
			{/each}
			<div class="flex flex-wrap gap-2">
				<button
					type="button"
					class="primary-button"
					onclick={() => {
						for (const key of sizeKeys) school.counts[key] = String(rosterCounts[key].defaultValue);
						reset = false;
					}}
				>
					Apply reset
				</button>
				<button type="button" class="secondary-button" onclick={() => (reset = false)}>
					Keep overrides
				</button>
			</div>
		{:else}
			<button type="button" class="secondary-button" onclick={() => (reset = true)}>
				Preview reset
			</button>
		{/if}
	</div>
{/if}
{#if !school.offerings && setup.mode === 'course' && view === 'Quick'}
	<p class="mt-2 text-sm text-teal-800">
		Use Guided for classroom sizes and subjects, or Advanced for grade population sources.
	</p>
{/if}
<div
	hidden={!!school.offerings || view === 'Quick' || setup.mode !== 'course'}
	class="mt-4 space-y-3 text-sm"
>
	<h3 class="font-semibold">Teaching plan</h3>
	<p class="text-slate-600">
		Leave fields blank to inherit the template. Separate subjects with commas.
	</p>
	<div class="grid gap-3 font-medium sm:grid-cols-2">
		{#if grades.some((g) => g.classrooms)}
			<label>
				Classrooms per grade<input
					class="form-input"
					type="number"
					min="1"
					disabled={view === 'Quick' || setup.mode !== 'course'}
					placeholder={String(grades.find((g) => g.classrooms)?.classrooms?.value)}
					bind:value={setup.classrooms}
				/>
			</label>
			<label>
				Students per classroom<input
					class="form-input"
					type="number"
					min="1"
					disabled={view === 'Quick' || setup.mode !== 'course'}
					placeholder={String(grades.find((g) => g.classSize)?.classSize?.value)}
					bind:value={setup.classSize}
				/>
			</label>
		{/if}
		<label>
			Core subjects<input
				class="form-input"
				name={field + 'core'}
				placeholder={grades[0]?.core.value.join(', ')}
				bind:value={setup.core}
			/>
		</label>
		<label>
			Related arts<input
				class="form-input"
				name={field + 'specials'}
				placeholder={grades[0]?.specials.value.join(', ')}
				bind:value={setup.specials}
			/>
		</label>
	</div>
	<input type="hidden" name={field + 'classrooms'} value={setup.classrooms ?? ''} />
	<input type="hidden" name={field + 'classSize'} value={setup.classSize ?? ''} />
	{#each Object.entries(setup.sources) as [grade, source] (grade)}
		<input type="hidden" name={field + grade + '.subject'} value={source.subject} />
		<input type="hidden" name={field + grade + '.sections'} value={source.sections ?? ''} />
		<input type="hidden" name={field + grade + '.seats'} value={source.seats ?? ''} />
	{/each}
	{#if !expanded.valid}
		<p class="text-red-800">{expanded.diagnostics[0].message}</p>
	{/if}
	<div
		class="divide-y divide-slate-200 overflow-hidden rounded-lg border border-slate-200 bg-white"
	>
		{#each grades as grade (grade.grade)}
			{@const label = grade.grade === 'KG' ? 'K' : Number(grade.grade)}
			{@const source = setup.sources[grade.grade]}
			<div class="space-y-2 p-3">
				<div class="flex flex-wrap justify-between gap-2 font-semibold">
					<span>Grade {label}</span>
					{#if source}<span>{source.sections} × {source.seats} · {source.subject}</span>
					{:else}<span>{grade.students.value} students · {grade.students.source}</span>{/if}
				</div>
				{#if grade.classrooms && grade.classSize}
					<p class="text-slate-600">
						{grade.classrooms.value} classrooms ({grade.classrooms.source}) × {grade.classSize
							.value} students ({grade.classSize.source})
					</p>
				{:else if view === 'Advanced'}
					<label class="block">
						Population source for grade {label}
						<select
							class="form-input"
							value={source?.subject ?? ''}
							onchange={(e) => selectSource(grade.grade, e.currentTarget.value)}
						>
							<option value="">Cohort · {grade.students.value} students</option>
							{#if source && !grade.offerings.some((o) => o.subject === source.subject)}<option
									value={source.subject}
								>
									{source.subject} (removed)
								</option>{/if}
							{#each grade.offerings as offering (offering.subject)}<option
									value={offering.subject}
								>
									{offering.subject}
								</option>{/each}
						</select>
					</label>
					{#if source}
						<div class="grid grid-cols-2 gap-3">
							<label>
								Source sections<input
									class="form-input"
									type="number"
									min="1"
									aria-label="Source sections for grade {label}"
									bind:value={source.sections}
								/>
							</label>
							<label>
								Seats per section<input
									class="form-input"
									type="number"
									min="1"
									aria-label="Seats per section for grade {label}"
									bind:value={source.seats}
								/>
							</label>
						</div>
					{/if}
				{/if}
				{#if view === 'Advanced'}
					<p class="wrap-anywhere text-slate-600">
						Core ({grade.core.source}) · {grade.core.value.join(', ')}<br />Related arts ({grade
							.specials.source}) · {grade.specials.value.join(', ')}
					</p>
				{/if}
			</div>
		{/each}
	</div>
	{#if reset && !school.offerings}
		<div class="space-y-2 rounded-lg bg-teal-50 p-3 text-teal-950">
			<p>Restore template sizes, subjects and population sources for the selected grades.</p>
			{#if impact}
				<p class="font-semibold">{counts?.students ?? '—'} → {impact.students} students</p>
				<p>{counts?.classes ?? '—'} → {impact.classes} classes</p>
			{/if}
			<div class="flex flex-wrap gap-2">
				<button
					type="button"
					class="primary-button"
					onclick={() => {
						school.setup = inherited;
						reset = false;
					}}
				>
					Apply reset
				</button>
				<button type="button" class="secondary-button" onclick={() => (reset = false)}>
					Keep overrides
				</button>
			</div>
		</div>
	{:else}
		<button class="secondary-button" type="button" onclick={() => (reset = true)}>
			Preview reset
		</button>
	{/if}
</div>
