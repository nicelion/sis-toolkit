<script lang="ts">
	import type { UserRow } from '#lib/roster.js';
	import { staffRoleNames } from '#lib/staff-role.js';
	import {
		activeStaffRoles,
		activeTeachingAssignments,
		teachingAssignmentFieldPrefix,
		type StaffRoleChangeFields,
		type StaffRoleRoster
	} from '#lib/staff-role-change.js';

	let {
		roster,
		users,
		effectiveDate,
		values
	}: {
		roster: StaffRoleRoster;
		users: Pick<UserRow, 'sourcedId' | 'givenName' | 'familyName'>[];
		effectiveDate: string;
		values?: StaffRoleChangeFields;
	} = $props();

	let selected = $state(false);
	let userId = $state('');
	let sourceRoleId = $state('');

	$effect(() => {
		selected = values?.selected ?? false;
		userId = values?.userId ?? '';
		sourceRoleId = values?.sourceRoleId ?? '';
	});

	const roles = $derived(effectiveDate ? activeStaffRoles(roster, effectiveDate) : []);
	const staffUserIds = $derived(new Set(roles.map(({ userSourcedId }) => userSourcedId)));
	const userRoles = $derived(roles.filter(({ userSourcedId }) => userSourcedId === userId));
	const sourceRole = $derived(userRoles.find(({ sourcedId }) => sourcedId === sourceRoleId));
	const assignments = $derived(
		sourceRole ? activeTeachingAssignments(roster, userId, effectiveDate) : []
	);
	const schoolNames = $derived(
		new Map(roster.orgs.map(({ sourcedId, name }) => [sourcedId, name]))
	);
	const classTitles = $derived(
		new Map(roster.classes.map(({ sourcedId, title }) => [sourcedId, title]))
	);
	const submittedChoices = $derived(
		values?.userId === userId
			? new Map(
					values?.teachingAssignments.map(({ enrollmentId, action }) => [enrollmentId, action])
				)
			: new Map<string, string>()
	);
</script>

<div class="mt-4 border-t border-slate-200 pt-4">
	<label class="flex items-center gap-2 text-sm font-semibold">
		<input
			type="checkbox"
			name="staffRoleChange"
			bind:checked={selected}
			class="rounded border-slate-400 text-teal-800 focus:ring-teal-700"
		/>
		Staff role change
	</label>
	{#if selected}
		{#if !effectiveDate}
			<p class="mt-2 text-sm text-slate-600">
				Choose an Effective date to see eligible Staff roles.
			</p>
		{:else if !roles.length}
			<p class="mt-2 text-sm text-slate-600">No Staff roles are active on the Effective date.</p>
		{/if}
		<div class="mt-4 grid gap-4 sm:grid-cols-2">
			<label class="text-sm font-semibold">
				Staff member
				<select name="staffRoleChange.userId" class="form-input" bind:value={userId} required>
					<option value="" disabled>Choose a staff member</option>
					{#each users.filter( ({ sourcedId }) => staffUserIds.has(sourcedId) ) as user (user.sourcedId)}
						<option value={user.sourcedId}>
							{user.givenName}
							{user.familyName} ({user.sourcedId})
						</option>
					{/each}
				</select>
			</label>
			<label class="text-sm font-semibold">
				Staff role to end
				<select
					name="staffRoleChange.sourceRoleId"
					class="form-input"
					bind:value={sourceRoleId}
					required
				>
					<option value="" disabled>Choose an active role</option>
					{#each userRoles as role (role.sourcedId)}
						<option value={role.sourcedId}>
							{staffRoleNames[role.role]} · {schoolNames.get(role.orgSourcedId)} ({role.sourcedId})
						</option>
					{/each}
				</select>
			</label>
			<label class="text-sm font-semibold">
				Replacement Staff role
				<select
					name="staffRoleChange.replacementRole"
					class="form-input"
					value={values?.replacementRole ?? ''}
					required
				>
					<option value="" disabled>Choose a replacement role</option>
					{#each Object.entries(staffRoleNames).filter(([role]) => role !== sourceRole?.role) as [role, label] (role)}
						<option value={role}>{label}</option>
					{/each}
				</select>
			</label>
		</div>
		{#if sourceRole && assignments.length}
			<fieldset class="mt-4 rounded-md border border-slate-200 px-3 pb-3">
				<legend class="px-1 text-sm font-semibold">Teaching assignments</legend>
				{#each assignments as assignment (assignment.sourcedId)}
					<label class="mt-2 block text-sm">
						{classTitles.get(assignment.classSourcedId)} · {schoolNames.get(
							assignment.schoolSourcedId
						)}
						({assignment.sourcedId})
						<select
							name={`${teachingAssignmentFieldPrefix}${assignment.sourcedId}`}
							class="form-input"
							value={submittedChoices.get(assignment.sourcedId) ?? ''}
							required
						>
							<option value="" disabled>Choose what happens to this assignment</option>
							<option value="end">End on Effective date</option>
							<option value="continue">Continue</option>
						</select>
					</label>
				{/each}
			</fieldset>
		{:else if sourceRole}
			<p class="mt-2 text-sm text-slate-600">
				No teaching assignments are active on the Effective date.
			</p>
		{/if}
	{/if}
</div>
