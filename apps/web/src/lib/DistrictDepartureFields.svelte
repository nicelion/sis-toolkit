<script lang="ts">
	import type { OrgRow } from '#lib/roster.js';
	import {
		departureFieldPrefixes,
		type DepartureFields,
		type DepartureGroup
	} from '#lib/district-departure.js';
	import { staffRoleNames } from '#lib/staff-role.js';

	let {
		group,
		orgs,
		grades,
		values
	}: {
		group: DepartureGroup;
		orgs: Pick<OrgRow, 'type' | 'sourcedId' | 'name'>[];
		grades: string[];
		values?: DepartureFields;
	} = $props();
	let selected = $derived(values?.selected ?? false);
	let student = $derived(group === 'student');
	let prefix = $derived(departureFieldPrefixes[group]);
	let scopeOrgs = $derived(
		orgs.filter(({ type }) => type === 'school' || (!student && type === 'district'))
	);
	let qualifications = $derived(
		student ? grades.map((grade) => [grade, grade]) : Object.entries(staffRoleNames)
	);
</script>

<label class="mt-4 flex items-center gap-2 text-sm font-semibold">
	<input
		type="checkbox"
		name={prefix}
		bind:checked={selected}
		class="rounded border-slate-400 text-teal-800 focus:ring-teal-700"
	/>
	{student ? 'Student departures' : 'Staff departures'}
</label>
{#if selected}
	<div class="mt-4 grid gap-4 sm:grid-cols-3">
		<label class="text-sm font-semibold">
			{student ? 'Student school' : 'Staff school or district'}
			<select name={`${prefix}.orgId`} class="form-input" value={values?.orgId ?? ''} required>
				<option value="" disabled>
					{student ? 'Choose a school' : 'Choose a school or district'}
				</option>
				{#each scopeOrgs as org (org.sourcedId)}
					<option value={org.sourcedId}>{org.name}</option>
				{/each}
			</select>
		</label>
		<label class="text-sm font-semibold">
			{student ? 'Student grade' : 'Staff role'}
			<select
				name={`${prefix}.qualification`}
				class="form-input"
				value={values?.qualification ?? ''}
				required
			>
				<option value="" disabled>{student ? 'Choose a grade' : 'Choose a staff role'}</option>
				{#each qualifications as [key, label] (key)}
					<option value={key}>{label}</option>
				{/each}
			</select>
		</label>
		<label class="text-sm font-semibold">
			{student ? 'Student departure count' : 'Staff departure count'}
			<input
				type="number"
				name={`${prefix}.count`}
				class="form-input"
				min="1"
				step="1"
				value={values?.count || '1'}
				required
			/>
		</label>
	</div>
{/if}
