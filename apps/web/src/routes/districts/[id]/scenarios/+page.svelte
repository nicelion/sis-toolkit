<script lang="ts">
	import { rosterQuery } from '#lib/roster-navigation.js';
	import { page } from '$app/state';
	import FamilyReport from '#lib/FamilyReport.svelte';
	import { resolve } from '$app/paths';
	import AccessChangeFields from '#lib/AccessChangeFields.svelte';
	import ClassPlacementFields from '#lib/ClassPlacementFields.svelte';
	import DepartureSelections from '#lib/DepartureSelections.svelte';
	import DistrictDepartureFields from '#lib/DistrictDepartureFields.svelte';
	import GradeProgressionFields from '#lib/GradeProgressionFields.svelte';
	import GraduationDecisions from '#lib/GraduationDecisions.svelte';
	import RosterArrivalFields from '#lib/RosterArrivalFields.svelte';
	import ScenarioChanges from '#lib/ScenarioChanges.svelte';
	import SchoolYearScenarioFields from '#lib/SchoolYearScenarioFields.svelte';
	import StaffRoleChangeFields from '#lib/StaffRoleChangeFields.svelte';
	import StudentMovementFields from '#lib/StudentMovementFields.svelte';
	import TeachingAssignmentChoices from '#lib/TeachingAssignmentChoices.svelte';
	import type { RosterOperation } from '#lib/roster-scenario.js';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let contextQuery = $derived(rosterQuery(page.url.searchParams));
	let scopeQuery = $derived(
		contextQuery.has('scope') ? 'scope=' + encodeURIComponent(contextQuery.get('scope')!) : ''
	);
	let placementCount = $state(0);
	let access = $state(false);
	let dirty = $state(false);
	let effectiveDate = $state('');
	let showCopiedOptions = $state(false);
	const copiedOptions = $derived(showCopiedOptions ? form?.copiedOptions : undefined);
	const placementRoster = $derived(
		copiedOptions && data.assignmentRoster
			? {
					...data.assignmentRoster,
					academicSessions: [
						...data.assignmentRoster.academicSessions,
						...copiedOptions.academicSessions
					],
					classes: [...data.assignmentRoster.classes, ...copiedOptions.classes]
				}
			: data.assignmentRoster
	);
	function editSchedule() {
		dirty = true;
		showCopiedOptions = false;
	}
	const gradeSchools = $derived(data.departureScopes.orgs.filter(({ type }) => type === 'school'));
	const historyDate = (date: string) => date.slice(0, 19).replace('T', ' ');

	$effect(() => {
		placementCount = form?.values?.placements.length ?? 0;
		access = form?.values?.access ?? false;
		effectiveDate = form?.values?.effectiveDate ?? data.latest?.scenario?.effectiveDate ?? '';
		dirty = false;
		showCopiedOptions = Boolean(form?.copiedOptions);
	});
</script>

{#snippet settingsChanges(operations: readonly RosterOperation[])}
	{#each operations as operation, i (i)}
		{#if operation.kind === 'settings'}
			<h3 class="mt-3 text-sm font-semibold">Generation settings changes</h3>
			<pre class="mt-2 overflow-x-auto rounded-lg bg-slate-50 p-3 text-sm">{JSON.stringify(
					operation.settings,
					null,
					2
				)}</pre>
		{/if}
	{/each}
{/snippet}

<svelte:head><title>Roster changes | OneRoster</title></svelte:head>

<div class="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm font-semibold text-teal-800">
	<a
		class="hover:underline"
		href={resolve(`/districts/[id]?settings&${contextQuery}`, { id: data.id })}
	>
		← District settings
	</a>
	<a
		class="text-sm font-semibold text-teal-800 hover:underline"
		href={resolve(`/districts/[id]?${contextQuery}`, { id: data.id })}
	>
		Dashboard
	</a>
	<a
		class="hover:underline"
		href={resolve(`/districts/[id]/exports?${contextQuery}`, { id: data.id })}
	>
		Roster exports
	</a>
</div>
<h1 class="mt-4 text-3xl font-bold tracking-tight text-slate-950 sm:text-4xl">Roster changes</h1>
<p class="mt-2 text-slate-600">{data.districtName}</p>

{#if form?.error}
	<p role="alert" class="mt-5 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-900">
		{form.error}
	</p>
{/if}

{#if data.historicalSettingsUnknown}
	<p class="mt-4 text-sm text-amber-800">
		This revision predates saved generation settings. The original roster is preserved. Future
		changes use the settings available at migration.
	</p>
{/if}
{#if data.selected}
	{@const revision = data.selected.revision}
	<section class="mt-7 rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
		<div class="flex flex-wrap items-start justify-between gap-3">
			<div>
				<h2 class="text-lg font-semibold">Roster revision {revision}</h2>
				{#if data.selected.scenario}
					<p class="mt-1 text-sm text-slate-600">
						Effective {data.selected.scenario.effectiveDate} · From revision
						{data.selected.scenario.sourceRevision}
					</p>
					<p class="mt-1 text-sm text-slate-600">
						Modified <time datetime={data.selected.scenario.modifiedAt}>
							{historyDate(data.selected.scenario.modifiedAt)} UTC
						</time>
					</p>
				{:else}
					<p class="mt-1 text-sm text-slate-600">Baseline roster</p>
				{/if}
			</div>
			<a
				class="secondary-button"
				download
				href={resolve(`/districts/[id]/scenarios/simulation?revision=${revision}`, { id: data.id })}
			>
				Download simulation JSON
			</a>
			<form method="POST" action="?/export">
				<input type="hidden" name="revision" value={revision} />
				<button class="secondary-button">Create complete Bulk export</button>
			</form>
		</div>
		{#if data.selected.scenario}
			{@render settingsChanges(data.selected.scenario.operations)}
			<DepartureSelections operations={data.selected.scenario.operations} users={data.users} />
			{#if data.assignmentRoster}
				<TeachingAssignmentChoices
					operations={data.selected.scenario.operations}
					roster={data.assignmentRoster}
					effectiveDate={data.selected.scenario.effectiveDate}
				/>
			{/if}
		{/if}
		{#if data.familyReport}
			<FamilyReport report={data.familyReport} />
		{/if}
		{#if data.savedChanges.length}
			<ScenarioChanges changes={data.savedChanges} />
		{/if}
	</section>

	{#if revision === data.latest?.revision}
		<form
			method="POST"
			action="?/preview"
			oninput={() => (dirty = true)}
			class="mt-7 rounded-xl border border-slate-200 bg-white p-5 sm:p-6"
		>
			<h2 class="text-lg font-semibold">New roster scenario</h2>
			<label class="mt-4 block max-w-xs text-sm font-semibold">
				Effective date
				<input
					class="form-input"
					type="date"
					name="effectiveDate"
					required
					min={data.latest.scenario?.effectiveDate}
					bind:value={effectiveDate}
				/>
			</label>
			<fieldset class="mt-5 rounded-lg border border-slate-200 px-4 pb-4">
				<legend class="px-1 font-semibold">Operations</legend>
				<label class="flex items-center gap-2 text-sm font-semibold">
					<input
						type="checkbox"
						name="access"
						bind:checked={access}
						class="rounded border-slate-400 text-teal-800 focus:ring-teal-700"
					/>
					Access-only change
				</label>
				{#if access}
					<AccessChangeFields
						users={data.users}
						userIds={form?.values?.accessUserIds}
						enabledUser={form?.values?.enabledUser}
						onedit={() => (dirty = true)}
					/>
				{/if}
				<div oninput={editSchedule}>
					<SchoolYearScenarioFields
						years={data.schoolYears}
						values={form?.values?.schoolYear}
						onedit={editSchedule}
					/>
				</div>
				{#if copiedOptions}
					<input type="hidden" name="scheduleKey" value={copiedOptions.key} />
					<p role="status" class="mt-2 text-sm text-teal-800">
						Copied classes are ready to select.
					</p>
				{/if}
				{#if placementRoster}
					<label
						class="mt-4 flex items-center gap-2 border-t border-slate-200 pt-4 text-sm font-semibold"
					>
						<input
							type="checkbox"
							checked={placementCount > 0}
							onchange={(event) => (placementCount = event.currentTarget.checked ? 1 : 0)}
							class="rounded border-slate-400 text-teal-800 focus:ring-teal-700"
						/>
						Class placement
					</label>
					{#if placementCount}
						<p class="mt-2 text-sm text-slate-600">
							Add enrollments for returning students or staff while keeping their previous
							assignments.
						</p>
						{#each Array(placementCount).keys() as i (i)}
							<fieldset class="mt-3 border-l-2 border-slate-200 pl-3">
								<legend class="text-sm font-semibold">Placement {i + 1}</legend>
								<input type="hidden" name="placement" value={i} />
								<ClassPlacementFields
									prefix={'classPlacement.' + i}
									roster={placementRoster}
									users={data.users}
									{effectiveDate}
									values={form?.values?.placements[i]}
								/>
							</fieldset>
						{/each}
						<button
							type="button"
							class="secondary-button mt-3"
							onclick={() => {
								placementCount++;
								dirty = true;
							}}
						>
							Add another placement
						</button>
						{#if placementCount > 1}
							<button
								type="button"
								class="secondary-button mt-3"
								onclick={() => {
									placementCount--;
									dirty = true;
								}}
							>
								Remove last placement
							</button>
						{/if}
					{/if}
					<StudentMovementFields
						roster={placementRoster}
						users={data.users}
						{effectiveDate}
						values={form?.values?.studentMovements}
					/>
					<details class="mt-4" open={Boolean(form?.values?.generationSettings)}>
						<summary class="cursor-pointer text-sm font-semibold">
							Change generation settings
						</summary>
						<p class="mt-2 text-sm text-slate-600">
							Enter only the changes. They apply to arrivals in this scenario and future revisions.
							Existing records stay the same.
						</p>
						<label class="mt-2 block text-sm font-semibold">
							Generation settings JSON
							<textarea
								class="form-input font-mono font-normal"
								name="generationSettings"
								rows="4"
								placeholder={'{"defaults":{"emails":{"student":"{sourcedId}@school.test"}}}'}
								value={form?.values?.generationSettings ?? ''}></textarea>
						</label>
					</details>
					<RosterArrivalFields
						schoolsConfig={data.schoolsConfig}
						group="student"
						roster={placementRoster}
						{effectiveDate}
						values={form?.values?.studentArrival}
					/>
					<RosterArrivalFields
						group="staff"
						roster={placementRoster}
						{effectiveDate}
						values={form?.values?.staffArrival}
					/>
				{/if}
				<DistrictDepartureFields
					group="student"
					{...data.departureScopes}
					values={form?.values?.studentDeparture}
				/>
				<DistrictDepartureFields
					group="staff"
					{...data.departureScopes}
					values={form?.values?.staffDeparture}
				/>
				{#if data.assignmentRoster}
					<StaffRoleChangeFields
						roster={data.assignmentRoster}
						users={data.users}
						{effectiveDate}
						values={form?.values?.staffRoleChange}
					/>
				{/if}
				<GradeProgressionFields
					operation="advanceGrade"
					students={data.gradeStudents}
					schools={gradeSchools}
					{effectiveDate}
					values={form?.values?.advanceGrade}
				/>
				<GradeProgressionFields
					operation="graduation"
					students={data.gradeStudents}
					schools={gradeSchools}
					{effectiveDate}
					values={form?.values?.graduation}
				/>
			</fieldset>
			<button class="primary-button mt-5">Preview changes</button>
		</form>

		{#if form?.preview && !dirty}
			<section
				aria-labelledby="scenario-preview-title"
				class="mt-7 rounded-xl border border-teal-200 bg-white p-5 sm:p-6"
			>
				<h2 id="scenario-preview-title" class="text-lg font-semibold">Scenario preview</h2>
				<p class="mt-1 text-sm text-slate-600">
					Effective {form.preview.effectiveDate} · From revision {form.preview.sourceRevision}
				</p>
				<ul aria-label="Change summary" class="mt-3 text-sm">
					{#each Object.entries(form.preview.summary) as [file, counts] (file)}
						{#if counts.added || counts.updated || counts.removed}
							<li>
								{file} · {counts.added} added · {counts.updated} updated · {counts.removed} removed
							</li>
						{/if}
					{/each}
				</ul>
				{@render settingsChanges(form.preview.operations)}
				<DepartureSelections operations={form.preview.operations} users={data.users} />
				{#if data.assignmentRoster}
					<TeachingAssignmentChoices
						operations={form.preview.operations}
						roster={data.assignmentRoster}
						effectiveDate={form.preview.effectiveDate}
					/>
				{/if}
				<GraduationDecisions
					candidates={form.preview.graduationCandidates}
					operations={form.preview.operations}
					students={data.gradeStudents}
				/>
				<ScenarioChanges changes={form.preview.changes} />
				<form method="POST" action="?/save" class="mt-5">
					<input type="hidden" name="token" value={form.preview.token} />
					<button class="primary-button">Save roster scenario</button>
				</form>
			</section>
		{/if}
	{:else}
		<a
			class="secondary-button mt-5"
			href={resolve(`/districts/[id]/scenarios?${scopeQuery}`, { id: data.id })}
		>
			Open latest roster revision
		</a>
	{/if}

	{#if data.revisions.length > 1}
		<section class="mt-7 rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
			<h2 class="text-lg font-semibold">Roster history</h2>
			<ul class="mt-3 divide-y divide-slate-200">
				{#each data.revisions as entry (entry.revision)}
					<li class="flex flex-wrap items-baseline justify-between gap-3 py-3">
						<a
							class="font-semibold text-teal-800 hover:underline"
							aria-current={entry.revision === revision ? 'page' : undefined}
							href={resolve(`/districts/[id]/scenarios?revision=${entry.revision}&${scopeQuery}`, {
								id: data.id
							})}
						>
							Revision {entry.revision}
						</a>
						<span class="text-sm text-slate-600">
							{entry.scenario ? `Effective ${entry.scenario.effectiveDate}` : 'Baseline roster'}
						</span>
					</li>
				{/each}
			</ul>
		</section>
	{/if}
{:else}
	<section class="mt-7 rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
		<p>Generate a baseline roster before planning a change.</p>
		<a
			class="primary-button mt-4"
			href={resolve(`/districts/[id]/exports?${contextQuery}`, { id: data.id })}
		>
			Generate baseline roster
		</a>
	</section>
{/if}
