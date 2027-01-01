<script lang="ts">
	import { nextGrades } from '@nicelion/oneroster-generator';
	import { isActiveOn } from '#lib/assignment-dates.js';
	import {
		districtGradeSequence,
		isStudentActiveOn,
		terminalGrade,
		type GradeStudent
	} from '#lib/grade-progression.js';

	let {
		operation,
		students,
		schools,
		effectiveDate,
		values
	}: {
		operation: 'advanceGrade' | 'graduation';
		students: GradeStudent[];
		schools: { sourcedId: string; name: string }[];
		effectiveDate: string;
		values?: { selected: boolean; userIds: string[] };
	} = $props();

	let selected = $state(false);
	let userIds: string[] = $state([]);
	let schoolId = $state('');
	let grade = $state('');

	const advancement = $derived(operation === 'advanceGrade');
	const eligible = $derived(
		effectiveDate
			? students.filter(
					(student) =>
						isStudentActiveOn(student, effectiveDate) &&
						(advancement
							? nextGrades(student.grades, districtGradeSequence)
							: student.grades.includes(terminalGrade))
				)
			: []
	);
	const selectedStudents = $derived(
		eligible.filter(({ sourcedId }) => userIds.includes(sourcedId))
	);
	const visible = $derived(
		eligible.filter(
			(student) =>
				(!schoolId ||
					student.memberships.some(
						(role) => role.orgSourcedId === schoolId && isActiveOn(role, effectiveDate)
					)) &&
				(!grade || student.grades.includes(grade))
		)
	);
	const visibleSelected = $derived(
		visible.length > 0 && visible.every(({ sourcedId }) => userIds.includes(sourcedId))
	);

	function updateSelection(ids: string[], checked: boolean) {
		userIds = checked
			? [...new Set([...userIds, ...ids])]
			: userIds.filter((id) => !ids.includes(id));
	}

	$effect(() => {
		selected = values?.selected ?? false;
		userIds = values?.userIds ?? [];
	});
</script>

<label class="mt-4 flex items-center gap-2 text-sm font-semibold">
	<input
		type="checkbox"
		name={operation}
		bind:checked={selected}
		class="rounded border-slate-400 text-teal-800 focus:ring-teal-700"
	/>
	{advancement ? 'Advance grades' : 'Graduation'}
</label>
{#if selected}
	{#if effectiveDate}
		<div class="mt-4 grid gap-4 sm:grid-cols-2">
			<label class="text-sm font-semibold">
				{advancement ? 'Advancement school' : 'Graduation school'}
				<select class="form-input" bind:value={schoolId}>
					<option value="">All schools</option>
					{#each schools as school (school.sourcedId)}
						<option value={school.sourcedId}>{school.name}</option>
					{/each}
				</select>
			</label>
			{#if advancement}
				<label class="text-sm font-semibold">
					Current grade
					<select class="form-input" bind:value={grade}>
						<option value="">All advancing grades</option>
						{#each districtGradeSequence.slice(0, -1) as option (option)}
							<option value={option}>{option}</option>
						{/each}
					</select>
				</label>
			{/if}
		</div>
		<fieldset class="mt-4">
			<legend class="font-semibold">
				{advancement ? 'Students to advance' : `Grade ${terminalGrade} students to graduate`}
			</legend>
			{#if visible.length}
				<label class="mt-2 flex items-baseline gap-2 text-sm font-semibold">
					<input
						type="checkbox"
						class="rounded border-slate-400 text-teal-800 focus:ring-teal-700"
						checked={visibleSelected}
						onchange={(event) =>
							updateSelection(
								visible.map(({ sourcedId }) => sourcedId),
								event.currentTarget.checked
							)}
					/>
					Select all in this group
				</label>
				<ul class="mt-2 grid max-h-52 gap-2 overflow-y-auto rounded border border-slate-200 p-3">
					{#each visible as student (student.sourcedId)}
						<li>
							<label class="flex items-baseline gap-2 text-sm">
								<input
									type="checkbox"
									class="rounded border-slate-400 text-teal-800 focus:ring-teal-700"
									checked={userIds.includes(student.sourcedId)}
									onchange={(event) =>
										updateSelection([student.sourcedId], event.currentTarget.checked)}
								/>
								<span>
									{student.givenName}
									{student.familyName}
									<span class="text-slate-600">
										· {student.sourcedId}
										{#if advancement}· Grade {student.grades.join(', ')}{/if}
									</span>
								</span>
							</label>
						</li>
					{/each}
				</ul>
			{:else}
				<p class="mt-2 text-sm text-slate-600">No eligible students in this group.</p>
			{/if}
			<p class="mt-2 text-sm text-slate-600">{selectedStudents.length} selected</p>
			{#each selectedStudents as student (student.sourcedId)}
				<input type="hidden" name={`${operation}.userId`} value={student.sourcedId} />
			{/each}
		</fieldset>
	{:else}
		<p class="mt-2 text-sm text-slate-600">Choose an Effective date to see eligible students.</p>
	{/if}
{/if}
