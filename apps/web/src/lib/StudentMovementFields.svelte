<script lang="ts">
	import type { Roster, UserRow } from '#lib/roster.js';
	import {
		classTermDates,
		classTermEndOn,
		isActiveOn,
		isEnrollmentActiveOn
	} from '#lib/assignment-dates.js';
	import type { StudentMovementFields } from '#lib/student-movement-fields.js';

	let {
		roster,
		users,
		effectiveDate,
		values
	}: {
		roster: Pick<Roster, 'academicSessions' | 'classes' | 'enrollments' | 'roles' | 'orgs'>;
		users: Pick<UserRow, 'sourcedId' | 'givenName' | 'familyName'>[];
		effectiveDate: string;
		values?: StudentMovementFields;
	} = $props();

	let sectionChange = $state(false);
	let sectionStudentId = $state('');
	let sourceEnrollmentId = $state('');
	let schoolTransfer = $state(false);
	let transferStudentId = $state('');
	let sourceSchoolId = $state('');
	let destinationSchoolId = $state('');

	$effect(() => {
		sectionChange = values?.sectionChange ?? false;
		sectionStudentId = values?.sectionStudentId ?? '';
		sourceEnrollmentId = values?.sourceEnrollmentId ?? '';
		schoolTransfer = values?.schoolTransfer ?? false;
		transferStudentId = values?.transferStudentId ?? '';
		sourceSchoolId = values?.sourceSchoolId ?? '';
		destinationSchoolId = values?.destinationSchoolId ?? '';
	});

	const schools = $derived(roster.orgs.filter(({ type }) => type === 'school'));
	const schoolIds = $derived(new Set(schools.map(({ sourcedId }) => sourcedId)));
	const termsByClass = $derived(classTermDates(roster));
	const roles = $derived(
		effectiveDate
			? roster.roles.filter(
					(row) =>
						row.role === 'student' &&
						schoolIds.has(row.orgSourcedId) &&
						isActiveOn(row, effectiveDate)
				)
			: []
	);
	const roleUsers = $derived(new Set(roles.map(({ userSourcedId }) => userSourcedId)));
	const activeEnrollments = $derived(
		effectiveDate
			? roster.enrollments.filter(
					(row) => row.role === 'student' && isEnrollmentActiveOn(row, effectiveDate, termsByClass)
				)
			: []
	);
	const sourceEnrollments = $derived(
		activeEnrollments.filter((row) => row.userSourcedId === sectionStudentId)
	);
	const sourceEnrollment = $derived(
		sourceEnrollments.find(({ sourcedId }) => sourcedId === sourceEnrollmentId)
	);
	const sectionDestinations = $derived(
		availableClasses(sectionStudentId, sourceEnrollment?.schoolSourcedId)
	);
	const transferSourceSchools = $derived(
		schools.filter((row) =>
			roles.some(
				(role) => role.userSourcedId === transferStudentId && role.orgSourcedId === row.sourcedId
			)
		)
	);
	const transferDestinationSchools = $derived(
		schools.filter((row) => row.sourcedId !== sourceSchoolId)
	);
	const transferDestinations = $derived(
		transferDestinationSchools.some(({ sourcedId }) => sourcedId === destinationSchoolId)
			? availableClasses(transferStudentId, destinationSchoolId)
			: []
	);

	function availableClasses(studentId: string, schoolId?: string) {
		const occupied = new Set(
			activeEnrollments
				.filter(({ userSourcedId }) => userSourcedId === studentId)
				.map(({ classSourcedId }) => classSourcedId)
		);
		return roster.classes.filter(
			(section) =>
				section.schoolSourcedId === schoolId &&
				!occupied.has(section.sourcedId) &&
				classTermEndOn(section.sourcedId, effectiveDate, termsByClass)
		);
	}
</script>

{#snippet studentOptions()}
	<option value="" disabled>Choose a student</option>
	{#each users.filter((user) => roleUsers.has(user.sourcedId)) as user (user.sourcedId)}
		<option value={user.sourcedId}>{user.givenName} {user.familyName} ({user.sourcedId})</option>
	{/each}
{/snippet}

<div class="mt-4 border-t border-slate-200 pt-4">
	<label class="flex items-center gap-2 text-sm font-semibold">
		<input
			type="checkbox"
			name="sectionChange"
			bind:checked={sectionChange}
			class="rounded border-slate-400 text-teal-800 focus:ring-teal-700"
		/>
		Class enrollment change
	</label>
	{#if sectionChange}
		{#if !effectiveDate}<p class="mt-2 text-sm text-slate-600">
				Choose an Effective date to see eligible assignments.
			</p>{/if}
		<div class="mt-4 grid gap-4 sm:grid-cols-2">
			<label class="text-sm font-semibold">
				Student changing sections
				<select
					name="sectionChange.userId"
					class="form-input"
					bind:value={sectionStudentId}
					required
				>
					{@render studentOptions()}
				</select>
			</label>
			<label class="text-sm font-semibold">
				Class enrollment to end
				<select
					name="sectionChange.sourceEnrollmentId"
					class="form-input"
					bind:value={sourceEnrollmentId}
					required
				>
					<option value="" disabled>Choose an active enrollment</option>
					{#each sourceEnrollments as enrollment (enrollment.sourcedId)}
						{@const section = roster.classes.find(
							({ sourcedId }) => sourcedId === enrollment.classSourcedId
						)}
						<option value={enrollment.sourcedId}>
							{section?.title} ({enrollment.classSourcedId})
						</option>
					{/each}
				</select>
			</label>
			<label class="text-sm font-semibold">
				Destination class
				<select
					name="sectionChange.destinationClassId"
					class="form-input"
					value={values?.sectionClassId ?? ''}
					required
				>
					<option value="" disabled>Choose an open section</option>
					{#each sectionDestinations as section (section.sourcedId)}
						<option value={section.sourcedId}>{section.title} ({section.sourcedId})</option>
					{/each}
				</select>
			</label>
		</div>
		{#if sourceEnrollment && !sectionDestinations.length}
			<p class="mt-2 text-sm text-slate-600">
				This student has no open sections at that school on the Effective date.
			</p>
		{/if}
	{/if}
</div>

<div class="mt-4 border-t border-slate-200 pt-4">
	<label class="flex items-center gap-2 text-sm font-semibold">
		<input
			type="checkbox"
			name="schoolTransfer"
			bind:checked={schoolTransfer}
			class="rounded border-slate-400 text-teal-800 focus:ring-teal-700"
		/>
		School transfer
	</label>
	{#if schoolTransfer}
		{#if !effectiveDate}<p class="mt-2 text-sm text-slate-600">
				Choose an Effective date to see eligible assignments.
			</p>{/if}
		<div class="mt-4 grid gap-4 sm:grid-cols-2">
			<label class="text-sm font-semibold">
				Student transferring
				<select
					name="schoolTransfer.userId"
					class="form-input"
					bind:value={transferStudentId}
					required
				>
					{@render studentOptions()}
				</select>
			</label>
			<label class="text-sm font-semibold">
				School to leave
				<select
					name="schoolTransfer.sourceSchoolId"
					class="form-input"
					bind:value={sourceSchoolId}
					required
				>
					<option value="" disabled>Choose the current school</option>
					{#each transferSourceSchools as school (school.sourcedId)}
						<option value={school.sourcedId}>{school.name}</option>
					{/each}
				</select>
			</label>
			<label class="text-sm font-semibold">
				Destination school
				<select
					name="schoolTransfer.destinationSchoolId"
					class="form-input"
					bind:value={destinationSchoolId}
					required
				>
					<option value="" disabled>Choose another school</option>
					{#each transferDestinationSchools as school (school.sourcedId)}
						<option value={school.sourcedId}>{school.name}</option>
					{/each}
				</select>
			</label>
		</div>
		{#if destinationSchoolId && destinationSchoolId !== sourceSchoolId}
			<fieldset class="mt-4 rounded-md border border-slate-200 px-3 pb-3">
				<legend class="px-1 text-sm font-semibold">Destination classes (optional)</legend>
				{#each transferDestinations as section (section.sourcedId)}
					<label class="mt-2 flex items-start gap-2 text-sm">
						<input
							type="checkbox"
							name="schoolTransfer.destinationClassIds"
							value={section.sourcedId}
							checked={values?.destinationClassIds.includes(section.sourcedId)}
							class="mt-0.5 rounded border-slate-400 text-teal-800 focus:ring-teal-700"
						/>
						{section.title} ({section.sourcedId})
					</label>
				{:else}
					<p class="mt-2 text-sm text-slate-600">
						No open classes at this school on the Effective date.
					</p>
				{/each}
			</fieldset>
		{/if}
	{/if}
</div>
