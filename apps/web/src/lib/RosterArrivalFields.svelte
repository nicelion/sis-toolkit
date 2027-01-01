<script lang="ts">
	import type { Roster } from '#lib/roster.js';
	import { classTermDates, classTermEndOn } from '#lib/assignment-dates.js';
	import { isStaffRole, staffRoleNames, staffEnrollmentRoles } from '#lib/staff-role.js';

	import {
		arrivalFieldPrefixes,
		type ArrivalGroup,
		type ArrivalFields
	} from '#lib/roster-arrival.js';

	let {
		group,
		roster,
		schoolsConfig,
		effectiveDate,
		values
	}: {
		group: ArrivalGroup;
		schoolsConfig?: { sourcedId?: string; grades: string[]; parentsPerStudent: number }[];
		roster: Pick<Roster, 'orgs' | 'classes' | 'academicSessions'>;
		effectiveDate: string;
		values?: ArrivalFields;
	} = $props();

	let selected = $state(false);
	let schoolId = $state('');
	let qualification = $state('');
	let classIds: string[] = $state([]);
	const student = $derived(group === 'student');
	const prefix = $derived(arrivalFieldPrefixes[group]);
	const schools = $derived(roster.orgs.filter(({ type }) => type === 'school'));
	const plan = $derived(schoolsConfig?.find((school) => school.sourcedId === schoolId));
	const qualifications = $derived(
		student ? (plan?.grades ?? []).map((grade) => [grade, grade]) : Object.entries(staffRoleNames)
	);
	const enrollmentRole = $derived(
		student
			? 'student'
			: isStaffRole(qualification)
				? staffEnrollmentRoles[qualification]
				: undefined
	);
	const terms = $derived(classTermDates(roster));
	const sections = $derived(
		roster.classes.filter(
			(section) =>
				section.schoolSourcedId === schoolId &&
				classTermEndOn(section.sourcedId, effectiveDate, terms)
		)
	);

	$effect(() => {
		selected = values?.selected ?? false;
		schoolId = values?.schoolId ?? '';
		qualification = values?.qualification ?? '';
		classIds = values?.classIds ?? [];
	});
</script>

<label class="mt-4 flex items-center gap-2 text-sm font-semibold">
	<input
		type="checkbox"
		name={prefix}
		bind:checked={selected}
		class="rounded border-slate-400 text-teal-800 focus:ring-teal-700"
	/>
	{student ? 'Student arrivals' : 'Staff arrivals'}
</label>
{#if selected}
	<div class="mt-4 grid gap-4 sm:grid-cols-3">
		<label class="text-sm font-semibold">
			{student ? 'Student arrival school' : 'Staff arrival school'}
			<select
				name={`${prefix}.schoolId`}
				class="form-input"
				bind:value={schoolId}
				onchange={() => {
					classIds = [];
					if (student) qualification = '';
				}}
				required
			>
				<option value="" disabled>Choose a school</option>
				{#each schools as school (school.sourcedId)}
					<option value={school.sourcedId}>{school.name}</option>
				{/each}
			</select>
		</label>
		<label class="text-sm font-semibold">
			{student ? 'Arrival grade' : 'Arrival staff role'}
			<select
				name={`${prefix}.qualification`}
				class="form-input"
				bind:value={qualification}
				onchange={() => (classIds = [])}
				required
			>
				<option value="" disabled>{student ? 'Choose a grade' : 'Choose a staff role'}</option>
				{#each qualifications as [key, label] (key)}
					<option value={key}>{label}</option>
				{/each}
			</select>
		</label>
		<label class="text-sm font-semibold">
			{student ? 'Student arrival count' : 'Staff arrival count'}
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
		{#if student}
			<label class="text-sm font-semibold">
				Parents per arriving student
				<input
					type="number"
					class="form-input"
					min="0"
					step="1"
					name={`${prefix}.parentsPerStudent`}
					value={values?.parentsPerStudent ?? ''}
					placeholder={String(plan?.parentsPerStudent ?? 'School default')}
				/>
			</label>
		{/if}
	</div>
	{#if schoolId && effectiveDate && (student || qualification)}
		<fieldset class="mt-3 rounded-lg border border-slate-200 px-3 pb-3">
			<legend class="px-1 text-sm font-semibold">Initial class enrollments</legend>
			{#if !enrollmentRole}
				<p class="text-sm text-slate-600">This staff role has no matching Class enrollment role.</p>
			{:else if sections.length === 0}
				<p class="text-sm text-slate-600">
					There are no classes at this school on the Effective date.
				</p>
			{:else}
				<p class="text-sm text-slate-600">
					Assign every new {student ? 'student' : 'staff member'} to the selected classes, or leave them
					unassigned.
				</p>
				{#if enrollmentRole === 'teacher'}
					<p class="mt-1 text-sm text-slate-600">
						Teaching assignments do not replace the primary teacher.
					</p>
				{/if}
				<div class="mt-2 grid gap-2 sm:grid-cols-2">
					{#each sections as section (section.sourcedId)}
						<label class="flex items-center gap-2 text-sm">
							<input
								type="checkbox"
								name={`${prefix}.classIds`}
								value={section.sourcedId}
								bind:group={classIds}
								class="rounded border-slate-400 text-teal-800 focus:ring-teal-700"
							/>
							{section.title} · {section.classCode || section.sourcedId} ({section.sourcedId})
						</label>
					{/each}
				</div>
			{/if}
		</fieldset>
	{/if}
{/if}
