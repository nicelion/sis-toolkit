<script lang="ts">
	import { untrack } from 'svelte';
	import {
		blankSession,
		type SchoolYearFields,
		type SchoolYearOption
	} from '#lib/school-year-scenario.js';

	let {
		years,
		values,
		onedit
	}: {
		years: SchoolYearOption[];
		values?: SchoolYearFields;
		onedit: () => void;
	} = $props();

	const sessionFields = [
		{ name: 'title', label: 'Name', type: 'text' },
		{ name: 'startDate', label: 'Start', type: 'date' },
		{ name: 'endDate', label: 'End', type: 'date' }
	] as const;

	let sourceYears = $derived(years.filter((year) => year.terms.some((term) => term.hasClasses)));
	let state = $state(
		untrack(() => ({
			create: values?.create ?? false,
			year: values?.year ?? blankSession(),
			terms: values?.terms.length ? values.terms : [blankSession()],
			copy: values?.copy ?? false,
			sourceYearId: values?.sourceYearId || sourceYears[0]?.sourcedId || '',
			destination: values?.destination ?? '',
			termMappings: values?.termMappings ?? []
		}))
	);
	let sourceYear = $derived(sourceYears.find((year) => year.sourcedId === state.sourceYearId));
	let savedDestinations = $derived(
		years.filter((year) => year.sourcedId !== state.sourceYearId && year.terms.length)
	);
	let destinationTerms = $derived(
		state.destination === 'created' && state.create
			? state.terms.map(({ title }, index) => ({
					value: String(index),
					label: title.trim() || `Term ${index + 1}`
				}))
			: (savedDestinations
					.find((year) => `saved:${year.sourcedId}` === state.destination)
					?.terms.map((term) => ({
						value: term.sourcedId,
						label: `${term.title} (${term.startDate} to ${term.endDate})`
					})) ?? [])
	);

	function adjustDestination() {
		if (state.destination === 'created' && state.create) return;
		if (savedDestinations.some((year) => `saved:${year.sourcedId}` === state.destination)) return;
		state.destination = state.create ? 'created' : '';
		state.termMappings = [];
	}

	function removeTerm(index: number) {
		state.terms.splice(index, 1);
		if (state.destination === 'created') {
			state.termMappings = state.termMappings.map(({ sourceTermId, destinationTerms }) => ({
				sourceTermId,
				destinationTerms: destinationTerms
					.filter((term) => Number(term) !== index)
					.map((term) => (Number(term) > index ? String(Number(term) - 1) : term))
			}));
		}
		onedit();
	}
</script>

<label class="mt-4 flex items-center gap-2 text-sm font-semibold">
	<input
		type="checkbox"
		name="createSchoolYear"
		checked={state.create}
		onchange={(event) => {
			state.create = event.currentTarget.checked;
			adjustDestination();
		}}
		class="rounded border-slate-400 text-teal-800 focus:ring-teal-700"
	/>
	Create a school year
</label>
{#if state.create}
	<div class="mt-3 grid gap-3 md:grid-cols-3">
		{#each sessionFields as field (field.name)}
			<label class="text-sm font-semibold">
				School year {field.label.toLowerCase()}
				<input
					class="form-input"
					type={field.type}
					name={`schoolYear.${field.name}`}
					bind:value={state.year[field.name]}
					required
				/>
			</label>
		{/each}
	</div>
	{#each state.terms as term, index (index)}
		<fieldset class="mt-3 rounded-lg border border-slate-200 p-3">
			<legend class="px-1 text-sm font-semibold">Term {index + 1}</legend>
			<div class="grid gap-3 md:grid-cols-3">
				{#each sessionFields as field (field.name)}
					<label class="text-sm font-semibold">
						{field.label}
						<input
							class="form-input"
							type={field.type}
							name={`schoolYear.term.${field.name}`}
							bind:value={term[field.name]}
							required
						/>
					</label>
				{/each}
			</div>
			{#if state.terms.length > 1}
				<button type="button" class="secondary-button mt-3" onclick={() => removeTerm(index)}>
					Remove term {index + 1}
				</button>
			{/if}
		</fieldset>
	{/each}
	<button
		type="button"
		class="secondary-button mt-3"
		onclick={() => {
			state.terms.push(blankSession());
			onedit();
		}}
	>
		Add a term
	</button>
{/if}

<label class="mt-4 flex items-center gap-2 text-sm font-semibold">
	<input
		type="checkbox"
		name="copyClassSchedule"
		bind:checked={state.copy}
		disabled={!sourceYears.length}
		onchange={adjustDestination}
		class="rounded border-slate-400 text-teal-800 focus:ring-teal-700"
	/>
	Copy a class schedule
</label>
{#if state.copy}
	<p class="mt-2 text-sm text-slate-600">
		Copies courses and class sections for the selected terms. Class enrollments stay unchanged.
	</p>
	<div class="mt-3 grid gap-3 md:grid-cols-2">
		<label class="text-sm font-semibold">
			Source school year
			<select
				class="form-input"
				name="copySchedule.sourceYearId"
				value={state.sourceYearId}
				onchange={(event) => {
					state.sourceYearId = event.currentTarget.value;
					adjustDestination();
					state.termMappings = [];
				}}
				required
			>
				{#each sourceYears as year (year.sourcedId)}
					<option value={year.sourcedId}>{year.title} ({year.sourcedId})</option>
				{/each}
			</select>
		</label>
		<label class="text-sm font-semibold">
			Destination school year
			<select
				class="form-input"
				name="copySchedule.destination"
				bind:value={state.destination}
				onchange={() => (state.termMappings = [])}
				required
			>
				<option value="" disabled>Choose a destination year</option>
				{#if state.create}
					<option value="created">New school year in this scenario</option>
				{/if}
				{#each savedDestinations as year (year.sourcedId)}
					<option value={`saved:${year.sourcedId}`}>{year.title} ({year.sourcedId})</option>
				{/each}
			</select>
		</label>
	</div>
	{#if !state.create && !savedDestinations.length}
		<p class="mt-3 text-sm text-slate-600">Select “Create a school year” to add a destination.</p>
	{/if}
	{#if destinationTerms.length && sourceYear}
		<p class="mt-3 text-sm text-slate-600">
			Select which destination terms receive each source term’s classes.
		</p>
		{#each sourceYear.terms.filter((term) => term.hasClasses) as sourceTerm (sourceTerm.sourcedId)}
			<fieldset class="mt-3 rounded-lg border border-slate-200 p-3">
				<legend class="px-1 text-sm font-semibold">Copy from {sourceTerm.title}</legend>
				{#each destinationTerms as term (term.value)}
					<label class="mb-1 flex items-center gap-2 text-sm">
						<input
							type="checkbox"
							name={`copySchedule.term.${sourceTerm.sourcedId}`}
							value={term.value}
							checked={state.termMappings
								.find(({ sourceTermId }) => sourceTermId === sourceTerm.sourcedId)
								?.destinationTerms.includes(term.value) ?? false}
							onchange={(event) => {
								const current =
									state.termMappings.find(
										({ sourceTermId }) => sourceTermId === sourceTerm.sourcedId
									)?.destinationTerms ?? [];
								state.termMappings = [
									...state.termMappings.filter(
										({ sourceTermId }) => sourceTermId !== sourceTerm.sourcedId
									),
									{
										sourceTermId: sourceTerm.sourcedId,
										destinationTerms: event.currentTarget.checked
											? [...current, term.value]
											: current.filter((value) => value !== term.value)
									}
								];
							}}
							class="rounded border-slate-400 text-teal-800 focus:ring-teal-700"
						/>
						{term.label}
					</label>
				{/each}
			</fieldset>
		{/each}
	{/if}
	<button type="submit" name="review" value="schedule" formnovalidate class="secondary-button mt-3">
		Preview copied classes
	</button>
	<p class="mt-2 text-sm text-slate-600">
		To assign people to these classes in this run, preview the copied classes first, select your
		assignments below, then preview the full scenario.
	</p>
{/if}
