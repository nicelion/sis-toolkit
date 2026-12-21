<script lang="ts">
	import { parseCourseSubjects, type PlanningDraft } from './district-profile';
	import type { Offering } from './offering-plan';
	import Meeting from './Meeting.svelte';
	let {
		draft = $bindable(),
		courses,
		name
	}: { draft: PlanningDraft; courses: Offering[]; name: (c: Offering) => string } = $props();
	function add() {
		draft.overrides ??= {};
		draft.overrides.teachers ??= [];
		const teachers = draft.overrides.teachers;
		teachers.push({ index: Math.max(-1, ...teachers.map((t) => t.index)) + 1 });
	}
</script>

{#each draft.overrides?.teachers ?? [] as teacher, i (i)}
	<fieldset class="min-w-0 space-y-3 rounded-lg bg-slate-50 p-3">
		<legend class="font-semibold">Teacher {teacher.index}</legend>
		<div class="grid items-end gap-2 sm:grid-cols-3">
			<label>
				Position<input
					class="form-input"
					type="number"
					min="0"
					required
					bind:value={teacher.index}
				/>
			</label>
			<label>
				Qualified subjects<input
					class="form-input"
					placeholder="Art, Music"
					value={teacher.qualifications?.join(', ') ?? ''}
					onchange={(e) =>
						(teacher.qualifications = e.currentTarget.value.trim()
							? parseCourseSubjects(e.currentTarget.value)
							: undefined)}
				/>
			</label>
			<button
				type="button"
				class="secondary-button"
				onclick={() => draft.overrides?.teachers?.splice(i, 1)}
			>
				Remove teacher override
			</button>
		</div>
		{#each teacher.assignments ?? [] as assignment, j (j)}
			<div class="grid gap-2 sm:grid-cols-3">
				<label>
					Teaching assignment<select
						class="form-input"
						value={assignment.courseSettingsId ?? courses[assignment.courseIndex]?.settingsId}
						onchange={(e) => {
							assignment.courseSettingsId = Number(e.currentTarget.value);
							assignment.courseIndex = courses.findIndex(
								(c) => c.settingsId === assignment.courseSettingsId
							);
						}}
					>
						{#each courses as c (c.settingsId)}<option value={c.settingsId}>
								{name(c)}
							</option>{/each}
					</select>
				</label>
				<label>
					Section index<input
						class="form-input"
						placeholder="All"
						min="0"
						type="number"
						bind:value={assignment.sectionIndex}
					/>
				</label>
				<label>
					Responsibility<select class="form-input" bind:value={assignment.responsibility}>
						<option value="lead">Lead</option><option value="co-teacher">Co-teacher</option><option
							value="support"
						>
							Support
						</option>
					</select>
				</label>
				{#each ['beginDate', 'endDate'] as key (key)}
					{@const field = key as 'beginDate' | 'endDate'}
					<label>
						{key === 'beginDate' ? 'Starts' : 'Ends before'}<input
							type="date"
							class="form-input"
							value={assignment[field] ?? ''}
							onchange={(e) => (assignment[field] = e.currentTarget.value || undefined)}
						/>
					</label>
				{/each}
				<button
					type="button"
					class="secondary-button"
					onclick={() => teacher.assignments?.splice(j, 1)}
				>
					Remove responsibility
				</button>
			</div>
		{/each}
		{#each teacher.unavailable ?? [] as rule, j (j)}
			<Meeting
				label="Unavailable"
				bind:meeting={() => rule, (value) => (teacher.unavailable![j] = value ?? {})}
			/>
			<button
				type="button"
				class="secondary-button"
				onclick={() => teacher.unavailable?.splice(j, 1)}
			>
				Remove restriction
			</button>
		{/each}
		<button
			type="button"
			class="secondary-button"
			disabled={!courses.length}
			onclick={() => {
				teacher.assignments ??= [];
				teacher.assignments.push({
					courseIndex: 0,
					courseSettingsId: courses[0].settingsId,
					sectionIndex: 0,
					responsibility: 'lead'
				});
			}}
		>
			Assign responsibility
		</button>
		<button
			type="button"
			class="secondary-button"
			onclick={() => {
				teacher.unavailable ??= [];
				teacher.unavailable.push({ weekdays: [1] });
			}}
		>
			Block time
		</button>
	</fieldset>
{/each}
<button type="button" class="secondary-button" onclick={add}>Edit teacher</button>
