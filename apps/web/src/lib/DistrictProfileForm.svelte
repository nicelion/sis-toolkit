<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { flushSync, untrack } from 'svelte';
	import SchoolSetup from './SchoolSetup.svelte';
	import FamilyPreferences from './FamilyPreferences.svelte';
	import IdFormat from './IdFormat.svelte';
	import EmailTemplates from './EmailTemplates.svelte';
	import {
		blankSchool,
		defaultSetup,
		countKeys,
		previewClasses,
		isCoursePlanCount,
		type PrefixKey,
		rosterCounts,
		schoolGradeLevels,
		type DistrictProfile
	} from './district-profile';

	let {
		initial,
		error,
		externalDefault
	}: { externalDefault?: boolean; initial: DistrictProfile<string>; error?: string } = $props();
	let districtAbbreviation = $state(untrack(() => initial.abbreviation ?? ''));
	let view = $state('Quick');
	let schools = $state(
		untrack(() =>
			initial.schools.map((school) => ({ ...school, setup: school.setup ?? defaultSetup() }))
		)
	);
	let terms = $state(
		untrack(() =>
			initial.calendar.terms.map((term) => ({
				...term,
				selected: initial.classTerms?.includes(term.title) ?? false
			}))
		)
	);
	const schoolCounts = countKeys.filter((key) => key !== 'parentsPerStudent');
	const steps = ['District', 'Calendar', 'Schools', 'Families', 'People'] as const;
	type Step = (typeof steps)[number];
	let step = $state<Step>('District');
	let current = $derived(steps.indexOf(step));
	let navigation = $state<HTMLElement>();
	let name = $state(untrack(() => initial.name));
	let year = $state(untrack(() => ({ ...initial.calendar })));
	let preset = $state(untrack(() => initial.familyOptions?.preset ?? 'realistic'));
	let districtId = $state(untrack(() => initial.sourcedId ?? ''));
	function navigate(next: Step) {
		if (!navigation) return;
		step = next;
		navigation.querySelectorAll('button')[steps.indexOf(next)].focus({ preventScroll: true });
		navigation.scrollIntoView({ block: 'start' });
	}

	// All steps stay mounted so the browser submits a single complete profile.
	function revealInvalid(event: Event) {
		const field = event.target;
		if (
			!(field instanceof HTMLElement) ||
			field !==
				(event.currentTarget as HTMLFormElement).querySelector(
					'input:invalid,select:invalid,textarea:invalid'
				)
		)
			return;
		const target = field.closest<HTMLElement>('[data-step]')?.dataset.step;
		if (target) flushSync(() => (step = target as Step));
	}

	let seed = $state(untrack(() => initial.seed));
	let preview = $derived(
		previewClasses(
			schools,
			Number(seed),
			{
				...year,
				terms: terms.map(({ title, startDate, endDate }) => ({ title, startDate, endDate }))
			},
			terms.length > 1 ? terms.filter((t) => t.selected).map((t) => t.title) : undefined,
			initial.courseCatalog
		)
	);
	let familyMode = $state(untrack(() => initial.familyMode ?? 'fixed'));
	function count(i: number, key: (typeof schoolCounts)[number]) {
		const school = schools[i];
		const counts = preview?.[i]?.counts;
		if (key === 'classesPerSchool')
			return counts?.classes ?? (school.setup.mode === 'course' ? '' : school.counts[key]);
		if (school.setup.mode === 'course') {
			if (key === 'studentsPerSchool') return counts?.students ?? '';
			if (key === 'teachersPerSchool') return counts?.teachers ?? '';
			if (key === 'coursesPerSchool') return counts?.courses ?? '';
		}
		return school.counts[key];
	}
	function total(key: 'studentsPerSchool' | 'teachersPerSchool' | 'adminsPerSchool') {
		return schools.reduce((sum, school, i) => sum + Number(count(i, key)), 0);
	}
	let unresolved = $derived(!preview && schools.some((s) => s.setup.mode === 'course'));
	let totals = $derived({
		Schools: schools.length,
		Students: unresolved ? '—' : total('studentsPerSchool'),
		Teachers: unresolved ? '—' : total('teachersPerSchool'),
		Administrators: total('adminsPerSchool')
	});
	let saving = $state(false);
</script>

{#snippet formats(keys: PrefixKey[])}
	<fieldset class="mt-6 border-t border-slate-200 pt-1">
		<legend class="pr-3 font-semibold">sourcedId formats</legend>
		<p class="mt-1 text-sm text-slate-600">
			Leave a prefix blank to use the default. Sequences start at 1.
		</p>
		<div class="mt-3 grid gap-4 lg:grid-cols-2">
			{#each keys as key (key)}<IdFormat entity={key} {initial} />{/each}
		</div>
	</fieldset>
{/snippet}

<nav
	aria-label="District setup"
	bind:this={navigation}
	class="mt-6 mb-5 grid scroll-mt-4 grid-cols-5 border-b border-slate-200"
>
	{#each steps as label, i (label)}
		<button
			type="button"
			aria-current={step === label ? 'step' : undefined}
			disabled={!navigation}
			onclick={() => navigate(label)}
			class="flex flex-col items-center justify-center gap-2 border-b-2 border-transparent py-3 text-xs font-semibold text-slate-500 hover:bg-teal-50 aria-[current=step]:border-teal-700 aria-[current=step]:text-teal-800 sm:flex-row sm:text-sm"
		>
			<span
				aria-hidden="true"
				class="grid size-6 place-items-center rounded-full text-xs {step === label
					? 'bg-teal-800 text-white'
					: 'bg-slate-200 text-slate-600'}"
			>
				{i + 1}
			</span>{label}
		</button>
	{/each}
</nav>
<div class="grid items-start gap-5 md:grid-cols-[minmax(0,1fr)_31%]">
	<form
		oninvalidcapture={revealInvalid}
		method="POST"
		action="?/save&settings"
		class="min-w-0 space-y-5"
		use:enhance={() => {
			saving = true;
			return async ({ update }) => {
				try {
					await update();
				} finally {
					saving = false;
				}
			};
		}}
	>
		<!-- Keep implicit form submission on Save district. -->
		<button type="submit" hidden disabled={saving}>Save district</button>
		{#if error}
			<p
				role="alert"
				class="rounded-lg border border-red-200 bg-red-50 p-4 text-sm font-medium text-red-900"
			>
				{error}
			</p>
		{/if}

		<section
			data-step="District"
			hidden={step !== 'District'}
			aria-labelledby="district-details"
			class="rounded-xl border border-slate-200 bg-white p-5 sm:p-6"
		>
			<h2 id="district-details" class="text-lg font-semibold tracking-tight">District details</h2>
			<div class="mt-4 grid max-w-2xl gap-3 lg:grid-cols-[1fr_14rem]">
				<label class="block text-sm font-medium">
					District name
					<input
						class="form-input"
						name="name"
						bind:value={name}
						placeholder="Pine Valley School District"
						required
					/>
				</label>
				<label class="block text-sm font-medium">
					District abbreviation <span class="font-normal text-slate-600">(optional)</span>
					<input class="form-input" name="abbreviation" bind:value={districtAbbreviation} />
				</label>
				<label class="block max-w-48 text-sm font-medium">
					Seed
					<input
						class="form-input tabular-nums"
						type="number"
						name="seed"
						value={seed}
						oninput={(event) => (seed = event.currentTarget.value)}
						step="1"
						required
					/>
				</label>

				<label class="block max-w-lg text-sm font-medium">
					District sourcedId override <span class="font-normal text-slate-600">(optional)</span>
					<input class="form-input" name="sourcedId" bind:value={districtId} />
				</label>
			</div>
			{#if externalDefault !== undefined}
				<label class="mt-4 block max-w-lg text-sm font-medium">
					SFTP account mode
					<select class="form-input" name="sftpMode">
						<option value="managed" selected={!externalDefault}>
							Managed · Create a local SFTPGo account
						</option>
						<option value="external" selected={externalDefault}>
							External · Use an existing account
						</option>
					</select>
				</label>
				<p class="mt-1 text-sm text-slate-600">
					External skips local account creation. Enter credentials in District settings after
					saving.
				</p>
			{/if}
			{@render formats(['district'])}
		</section>
		<section
			data-step="Calendar"
			hidden={step !== 'Calendar'}
			aria-labelledby="district-calendar"
			class="rounded-xl border border-slate-200 bg-white p-5 sm:p-6"
		>
			<h2 id="district-calendar" class="text-lg font-semibold tracking-tight">Academic calendar</h2>
			<p class="mt-1 text-sm text-slate-600">
				End dates are the first day outside the school year or term.
			</p>
			<div class="mt-4 grid gap-3 lg:grid-cols-3">
				<label>
					School year name<input
						required
						class="form-input"
						name="calendar.title"
						bind:value={year.title}
					/>
				</label>
				<label>
					School year start<input
						required
						class="form-input"
						type="date"
						name="calendar.startDate"
						bind:value={year.startDate}
					/>
				</label>
				<label>
					School year end<input
						required
						class="form-input"
						type="date"
						name="calendar.endDate"
						bind:value={year.endDate}
					/>
				</label>
			</div>
			{#each terms as term, i (term)}
				<fieldset class="mt-4 grid gap-3 lg:grid-cols-3">
					<legend class="font-semibold">Term {i + 1}</legend>
					<label>
						Term name<input
							required
							class="form-input"
							name="calendar.termTitle"
							bind:value={term.title}
						/>
					</label>
					<label>
						Term start<input
							required
							class="form-input"
							type="date"
							name="calendar.termStartDate"
							bind:value={term.startDate}
						/>
					</label>
					<label>
						Term end<input
							required
							class="form-input"
							type="date"
							name="calendar.termEndDate"
							bind:value={term.endDate}
						/>
					</label>
					{#if terms.length > 1}
						<label class="lg:col-span-2">
							<input type="checkbox" name="classTerm" value={i} bind:checked={term.selected} />
							Assign classes to {term.title || 'this term'} by default
						</label>
						<button type="button" class="secondary-button" onclick={() => terms.splice(i, 1)}>
							Remove term
						</button>
					{/if}
				</fieldset>
			{/each}
			<button
				type="button"
				class="secondary-button mt-4"
				onclick={() => terms.push({ title: '', startDate: '', endDate: '', selected: false })}
			>
				Add term
			</button>
			{@render formats(['schoolYear', 'term'])}
		</section>

		<section
			data-step="Schools"
			hidden={step !== 'Schools'}
			aria-labelledby="district-schools"
			class="rounded-xl border border-slate-200 bg-white p-5 sm:p-6"
		>
			<div class="flex flex-wrap items-center justify-between gap-3">
				<div>
					<h2 id="district-schools" class="text-lg font-semibold tracking-tight">Schools</h2>
					<p class="mt-1 text-sm text-slate-600">
						Set grade levels and roster sizes. Opening school details saves the district.
					</p>
				</div>
				<button
					type="button"
					class="secondary-button"
					onclick={() => schools.push({ ...blankSchool(), setup: defaultSetup() })}
				>
					<span aria-hidden="true">+</span> Add school
				</button>
			</div>

			<div
				class="mt-4 inline-flex rounded-lg bg-slate-100 p-1"
				role="group"
				aria-label="Setup view"
			>
				{#each ['Quick', 'Guided', 'Advanced'] as label (label)}
					<button
						type="button"
						class="rounded-md px-3 py-2 text-sm font-medium text-slate-600 aria-pressed:bg-white aria-pressed:text-teal-900 aria-pressed:shadow-sm"
						aria-pressed={view === label}
						onclick={() => (view = label)}
					>
						{label}
					</button>
				{/each}
			</div>
			{#each schools as school, index (school)}
				<fieldset class="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-4 sm:p-5">
					<legend class="px-1 text-sm font-semibold">School {index + 1}</legend>
					<input type="hidden" name="school" value={index} />
					<input type="hidden" name="school.{index}.id" value={school.id ?? ''} />
					<div class="grid items-end gap-3 sm:grid-cols-2">
						<label class="block text-sm font-medium">
							School name
							<input
								class="form-input"
								name="school.{index}.name"
								bind:value={school.name}
								required
							/>
						</label>
						<label class="block text-sm font-medium">
							School abbreviation <span class="font-normal text-slate-600">(optional)</span>
							<input
								class="form-input"
								name="school.{index}.abbreviation"
								bind:value={school.abbreviation}
							/>
						</label>
						<label class="block text-sm font-medium">
							School sourcedId override <span class="font-normal text-slate-600">(optional)</span>
							<input
								class="form-input"
								name="school.{index}.sourcedId"
								bind:value={school.sourcedId}
							/>
						</label>
						<button
							type="button"
							class="min-h-9 justify-self-start rounded px-2 text-sm font-medium text-slate-600 hover:bg-white hover:text-red-800"
							aria-label="Remove school {index + 1}"
							onclick={() => schools.splice(index, 1)}
						>
							Remove
						</button>
					</div>
					<details class="mt-3" open={view === 'Advanced'}>
						<summary class="cursor-pointer text-sm font-medium">School overrides</summary>
						<label class="block text-sm">
							People and assignments (JSON)
							<textarea
								class="form-input font-mono text-xs"
								name="school.{index}.overrides"
								rows="3"
								value={school.overrides ? JSON.stringify(school.overrides, null, 2) : ''}
								placeholder={'{"teachers":[{"index":0,"sourcedId":"sarah","givenName":"Sarah"}]}'}
							></textarea>
						</label>
					</details>
					<SchoolSetup
						{school}
						{index}
						setup={school.setup}
						{view}
						counts={preview?.[index]?.counts}
					/>
					<fieldset class="mt-4">
						<legend class="text-sm font-semibold">Grade Levels</legend>
						{#if school.offerings && school.setup.mode === 'course'}
							{#each school.grades ?? [] as grade (grade)}<input
									type="hidden"
									name="school.{index}.grade"
									value={grade}
								/>{/each}
						{/if}
						<div class="mt-2 flex flex-wrap gap-2">
							{#each schoolGradeLevels as grade (grade)}
								<label
									class="inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-md border border-slate-200 bg-white px-2.5 text-sm has-checked:border-teal-700 has-checked:bg-teal-50"
								>
									<input
										type="checkbox"
										disabled={!!school.offerings && school.setup.mode === 'course'}
										name="school.{index}.grade"
										value={grade}
										bind:group={school.grades}
										aria-label={grade === 'KG' ? 'Kindergarten' : 'Grade ' + Number(grade)}
										class="rounded border-slate-400 text-teal-800 focus:ring-teal-700"
									/>
									{grade === 'KG' ? 'K' : Number(grade)}
								</label>
							{/each}
						</div>
					</fieldset>
					<div class="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-3">
						{#each schoolCounts as key (key)}
							{@const derived =
								school.setup.mode === 'course' &&
								(key === 'studentsPerSchool' || key === 'teachersPerSchool')}
							{@const readOnly = isCoursePlanCount(key) || derived}
							{#if derived}<input
									type="hidden"
									name="school.{index}.{key}"
									value={school.counts[key]}
								/>{/if}
							<label class="block text-sm font-medium">
								{rosterCounts[key].label}
								<input
									class="form-input tabular-nums read-only:bg-slate-100"
									type="number"
									name={readOnly ? undefined : `school.${index}.${key}`}
									value={count(index, key)}
									oninput={(event) => {
										if (!readOnly) school.counts[key] = event.currentTarget.value;
									}}
									min="0"
									step="1"
									readonly={readOnly}
									required={!readOnly}
								/>
							</label>
						{/each}
					</div>
					{#if school.setup.mode === 'course'}
						<p class="mt-2 text-sm text-slate-600">
							{preview
								? 'Students, teachers, courses and classes are calculated.'
								: 'Check grade levels, subjects and population sources to preview totals.'}
						</p>
					{:else}
						<p class="mt-2 text-sm text-slate-600">
							Edit course and class totals in School details.
						</p>{/if}
					<button
						type="submit"
						name="editSchool"
						value={index}
						class="secondary-button mt-4"
						aria-label={school.name
							? `School details for ${school.name}`
							: `Details for school ${index + 1}`}
						disabled={saving}
					>
						School details <span aria-hidden="true">→</span>
					</button>
				</fieldset>
			{:else}
				<p class="mt-4 text-sm text-slate-600">No schools configured.</p>
			{/each}
			{@render formats(['school', 'course', 'class', 'enrollment'])}
		</section>
		<section
			data-step="Families"
			hidden={step !== 'Families'}
			class="rounded-xl border border-slate-200 bg-white p-5 sm:p-6"
		>
			<h2 class="mb-4 text-lg font-semibold tracking-tight">Families</h2>
			<div>
				<label class="block text-sm font-medium">
					Family contacts
					<select class="form-input" name="familyMode" bind:value={familyMode}>
						<option value="realistic">Realistic families</option>
						<option value="fixed">Fixed parents per student</option>
						<option value="none">No contacts</option>
					</select>
				</label>
			</div>
			{#if familyMode === 'realistic'}
				<FamilyPreferences bind:preset initial={initial.familyOptions} />
			{/if}
			{#each schools as school, index (school)}
				{#if familyMode === 'fixed'}
					<label class="mt-4 block text-sm font-medium">
						Parents per student · {school.name || 'School ' + (index + 1)}
						<input
							class="form-input max-w-40"
							type="number"
							min="0"
							required
							name="school.{index}.parentsPerStudent"
							value={school.counts.parentsPerStudent}
							oninput={(event) => (school.counts.parentsPerStudent = event.currentTarget.value)}
						/>
					</label>
				{:else}
					<input
						type="hidden"
						name="school.{index}.parentsPerStudent"
						value={school.counts.parentsPerStudent || rosterCounts.parentsPerStudent.defaultValue}
					/>
				{/if}
			{/each}
			{@render formats(['parent'])}
		</section>

		<section
			data-step="People"
			hidden={step !== 'People'}
			class="space-y-6 rounded-xl border border-slate-200 bg-white p-5 sm:p-6"
		>
			<h2 class="text-lg font-semibold tracking-tight">People and roles</h2>
			{@render formats(['student', 'teacher', 'admin', 'role'])}
			<EmailTemplates initial={initial.emailTemplates} {districtAbbreviation} {schools} />
		</section>
		<div class="flex flex-wrap items-center gap-3">
			{#if current > 0}<button
					type="button"
					class="secondary-button"
					disabled={!navigation}
					onclick={() => navigate(steps[current - 1])}
				>
					Back
				</button>
			{:else}<a href={resolve('/')} class="secondary-button">Cancel</a>{/if}
			<button
				class={current === steps.length - 1
					? 'primary-button ml-auto'
					: 'ml-auto text-sm font-semibold text-teal-800 hover:underline'}
				disabled={saving}
			>
				{saving ? 'Saving…' : 'Save district'}
			</button>
			{#if current < steps.length - 1}<button
					class="primary-button"
					type="button"
					disabled={!navigation}
					onclick={() => navigate(steps[current + 1])}
				>
					Next <span aria-hidden="true">→</span>
				</button>{/if}
		</div>
	</form>
	<aside
		aria-label="District preview"
		class="overflow-hidden rounded-xl border border-slate-200 bg-white text-sm wrap-anywhere md:sticky md:top-5"
	>
		<div class="bg-teal-950 p-5 text-white">
			<h2 class="text-xs font-semibold tracking-widest text-teal-200 uppercase">
				District preview
			</h2>
			<p class="mt-2 text-xl font-semibold tracking-tight">{name.trim() || 'Untitled district'}</p>
			{#if districtAbbreviation || districtId}<p class="mt-1 text-teal-100">
					{[districtAbbreviation, districtId].filter(Boolean).join(' · ')}
				</p>{/if}
		</div>
		<div class="divide-y divide-slate-200 px-5">
			<dl class="grid grid-cols-2 gap-3 py-4">
				{#each Object.entries(totals) as [label, count] (label)}
					<div class="flex flex-col-reverse">
						<dt class="text-xs text-slate-600">{label}</dt>
						<dd class="text-xl font-semibold tabular-nums">
							{count.toLocaleString()}
						</dd>
					</div>
				{/each}
			</dl>
			<div class="py-4">
				<h3 class="font-semibold">{year.title || 'School year'}</h3>
				<p class="mt-1 text-xs text-slate-600">{year.startDate} – {year.endDate}</p>
				{#each terms as term, i (term)}<p class="mt-1 text-slate-600">
						{term.title || 'Term ' + (i + 1)}
					</p>{/each}
			</div>
			<div class="py-4">
				<h3 class="font-semibold">Schools</h3>
				{#each schools as school, i (school)}
					<div class="mt-2">
						<p>{school.name.trim() || 'School ' + (i + 1)}</p>
						<p class="text-xs text-slate-600">
							{count(i, 'studentsPerSchool') || '—'} students · {count(i, 'classesPerSchool') ||
								'—'} classes
						</p>
					</div>
				{:else}No schools yet{/each}
			</div>
			<div class="py-4">
				<h3 class="font-semibold">Families</h3>
				<p class="mt-1 text-slate-600 first-letter:uppercase">
					{familyMode === 'realistic'
						? preset + ' families'
						: familyMode === 'fixed'
							? 'Fixed parents per student'
							: 'No contacts'}
				</p>
			</div>
		</div>
	</aside>
</div>
