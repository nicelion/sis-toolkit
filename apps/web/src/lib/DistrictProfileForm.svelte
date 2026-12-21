<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { untrack } from 'svelte';
	import FamilyPreferences from './FamilyPreferences.svelte';
	import IdFormat from './IdFormat.svelte';
	import EmailTemplates from './EmailTemplates.svelte';
	import {
		blankSchool,
		countKeys,
		previewClasses,
		isCoursePlanCount,
		prefixKeys,
		rosterCounts,
		schoolGradeLevels,
		type DistrictProfile
	} from './district-profile';

	let { initial, error }: { initial: DistrictProfile<string>; error?: string } = $props();
	let districtAbbreviation = $state(untrack(() => initial.abbreviation ?? ''));
	let schools = $state(untrack(() => initial.schools.map((school) => ({ ...school }))));
	let terms = $state(
		untrack(() =>
			initial.calendar.terms.map((term) => ({
				...term,
				selected: initial.classTerms?.includes(term.title) ?? false
			}))
		)
	);
	let advancedOpen = $derived(Boolean(error));
	let seed = $state(untrack(() => initial.seed));
	let preview = $derived(
		previewClasses(schools, Number(seed), initial.calendar, initial.classTerms)
	);
	let familyMode = $state(untrack(() => initial.familyMode ?? 'fixed'));
	let saving = $state(false);
</script>

<form
	method="POST"
	action="?/save&settings"
	class="mt-7 space-y-5"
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
		aria-labelledby="district-details"
		class="rounded-xl border border-slate-200 bg-white p-5 sm:p-6"
	>
		<h2 id="district-details" class="text-lg font-semibold tracking-tight">District details</h2>
		<div class="mt-4 grid max-w-2xl gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,14rem)]">
			<label class="block text-sm font-medium">
				District name
				<input
					class="form-input"
					name="name"
					value={initial.name}
					placeholder="Pine Valley School District"
					required
				/>
			</label>
			<label class="block text-sm font-medium">
				District abbreviation <span class="font-normal text-slate-600">(optional)</span>
				<input class="form-input" name="abbreviation" bind:value={districtAbbreviation} />
			</label>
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
			<FamilyPreferences initial={initial.familyOptions} />
		{/if}
	</section>

	<section
		aria-labelledby="district-calendar"
		class="rounded-xl border border-slate-200 bg-white p-5 sm:p-6"
	>
		<h2 id="district-calendar" class="text-lg font-semibold tracking-tight">Academic calendar</h2>
		<p class="mt-1 text-sm text-slate-600">
			End dates are the first day outside the school year or term.
		</p>
		<div class="mt-4 grid gap-3 sm:grid-cols-3">
			<label>
				School year name<input
					required
					class="form-input"
					name="calendar.title"
					value={initial.calendar.title}
				/>
			</label>
			<label>
				School year start<input
					required
					class="form-input"
					type="date"
					name="calendar.startDate"
					value={initial.calendar.startDate}
				/>
			</label>
			<label>
				School year end<input
					required
					class="form-input"
					type="date"
					name="calendar.endDate"
					value={initial.calendar.endDate}
				/>
			</label>
		</div>
		{#each terms as term, i (term)}
			<fieldset class="mt-4 grid gap-3 sm:grid-cols-3">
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
					<label class="sm:col-span-2">
						<input type="checkbox" name="classTerm" value={i} bind:checked={term.selected} /> Assign
						classes to {term.title || 'this term'} by default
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
	</section>

	<section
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
			<button type="button" class="secondary-button" onclick={() => schools.push(blankSchool())}>
				<span aria-hidden="true">+</span> Add school
			</button>
		</div>

		{#each schools as school, index (school)}
			<fieldset class="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-4 sm:p-5">
				<legend class="px-1 text-sm font-semibold">School {index + 1}</legend>
				<input type="hidden" name="school" value={index} />
				<input type="hidden" name="school.{index}.id" value={school.id ?? ''} />
				<div
					class="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1.5fr)_auto]"
				>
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
				<details class="mt-3">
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
				<fieldset class="mt-4">
					<legend class="text-sm font-semibold">Grade Levels</legend>
					<p class="mt-1 text-sm text-slate-600">
						The baseline roster distributes the student total across the selected grades.
					</p>
					<div class="mt-2 flex flex-wrap gap-2">
						{#each schoolGradeLevels as grade (grade)}
							<label
								class="inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-md border border-slate-200 bg-white px-2.5 text-sm has-checked:border-teal-700 has-checked:bg-teal-50"
							>
								<input
									type="checkbox"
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
				<div class="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
					{#each countKeys as key (key)}
						{@const readOnly = isCoursePlanCount(key)}
						<label
							class="block text-sm font-medium"
							class:hidden={key === 'parentsPerStudent' && familyMode !== 'fixed'}
						>
							{rosterCounts[key].label}
							<input
								class="form-input tabular-nums read-only:bg-slate-100"
								type="number"
								name={readOnly ? undefined : `school.${index}.${key}`}
								value={key === 'classesPerSchool'
									? (preview?.[index]?.counts.classes ?? school.counts[key])
									: school.counts[key]}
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
				<p class="mt-2 text-sm text-slate-600">Edit course and class totals in School details.</p>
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
	</section>

	<details class="rounded-xl border border-slate-200 bg-white p-5 sm:p-6" bind:open={advancedOpen}>
		<summary class="cursor-pointer rounded-sm text-lg font-semibold tracking-tight">
			Advanced settings
		</summary>
		<div class="mt-5 space-y-6">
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
				<input class="form-input" name="sourcedId" value={initial.sourcedId} />
			</label>

			<fieldset class="border-t border-slate-200 pt-1">
				<legend class="pr-3 font-semibold">sourcedId formats</legend>
				<p class="mt-1 text-sm text-slate-600">
					Leave a prefix blank for defaults. Sequences start at 1. Padding sets the minimum digit
					count. Templates require {'{sequence}'} and can include {'{year}'}, {'{districtAbbreviation}'}
					or {'{schoolAbbreviation}'} when available.
				</p>
				<div class="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
					{#each prefixKeys as key (key)}
						<IdFormat entity={key} {initial} />
					{/each}
				</div>
			</fieldset>

			<EmailTemplates initial={initial.emailTemplates} {districtAbbreviation} {schools} />
		</div>
	</details>

	<div class="flex flex-wrap items-center gap-3">
		<button class="primary-button" disabled={saving}>{saving ? 'Saving…' : 'Save district'}</button>
		<a href={resolve('/')} class="secondary-button">Cancel</a>
	</div>
</form>
