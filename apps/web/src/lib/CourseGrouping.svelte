<script lang="ts">
	import Meeting from './Meeting.svelte';
	import type { Offering } from './offering-plan';
	let {
		course = $bindable(),
		terms,
		grades
	}: { grades: string[]; terms: string[]; course: Offering } = $props();
</script>

<details class="rounded-lg bg-slate-50 p-3">
	<summary class="cursor-pointer font-semibold">Grouping and meetings</summary>
	<label>
		Grouping<select
			id={'grouping-' + course.settingsId}
			class="form-input"
			value={course.cohortSeats ? 'custom' : course.keepCohorts ? 'keep' : 'independent'}
			onchange={(e) => {
				course.keepCohorts = e.currentTarget.value === 'keep';
				course.cohortSeats =
					e.currentTarget.value === 'custom'
						? Array.from({ length: Math.min(100, course.sections ?? 1) }, () => ({}))
						: undefined;
			}}
		>
			<option value="keep">Keep classrooms together</option><option value="independent">
				Independent sections
			</option><option value="custom">Split or combine classrooms</option>
		</select>
	</label>
	{#if course.cohortSeats}
		<p>
			Enter cohort seats per section as grade:index=count, separated by commas. Classroom indexes
			start at 0.
		</p>
		{#each course.cohortSeats as seats, i (i)}
			<label>
				Section {i + 1} seats<input
					class="form-input"
					placeholder="03:0=10, 03:1=12"
					value={Object.entries(seats)
						.map(([id, n]) => id + '=' + n)
						.join(', ')}
					onchange={(e) =>
						(course.cohortSeats![i] = Object.fromEntries(
							e.currentTarget.value.split(',').map((v) => {
								const [id, n] = v.trim().split('=');
								return [id, Number(n)];
							})
						))}
				/>
			</label>
		{/each}
		<button type="button" class="secondary-button" onclick={() => course.cohortSeats?.push({})}>
			Add section allocation
		</button>
		<button type="button" class="secondary-button" onclick={() => course.cohortSeats?.pop()}>
			Remove last allocation
		</button>
	{/if}
	<div class="grid gap-2 sm:grid-cols-3">
		{#each grades as grade, i (grade)}
			<label>
				Grade weight {grade}<input
					class="form-input"
					type="number"
					min="0"
					step="any"
					placeholder="1"
					id={i === 0 ? 'gradeWeights-' + course.settingsId : undefined}
					value={course.gradeWeights?.[grade]}
					onchange={(e) => {
						const input = e.currentTarget;
						if (input.value)
							course.gradeWeights = { ...course.gradeWeights, [grade]: input.valueAsNumber };
						else if (course.gradeWeights) {
							delete course.gradeWeights[grade];
							if (!Object.keys(course.gradeWeights).length) course.gradeWeights = undefined;
						}
					}}
				/>
			</label>
		{/each}
	</div>
	<div class="flex flex-wrap gap-2">
		{#each Object.entries( { scheduled: 'Schedule time', requiresTeacher: 'Assign teacher', includeInExport: 'Export', countsTowardLoad: 'Count toward load' } ) as [key, title] (key)}
			{@const flag = key as
				'scheduled' | 'requiresTeacher' | 'includeInExport' | 'countsTowardLoad'}
			<label>
				<input
					type="checkbox"
					checked={course[flag] !== false}
					onchange={(e) => (course[flag] = e.currentTarget.checked)}
				/>
				{title}
			</label>
		{/each}
	</div>
	<Meeting id={'meeting-' + course.settingsId} label="Meeting" bind:meeting={course.meeting} />
	<div class="flex flex-wrap gap-3">
		Terms (blank inherits district)
		{#each terms as term, i (term)}
			<label>
				<input
					type="checkbox"
					id={i === 0 ? 'terms-' + course.settingsId : undefined}
					checked={course.terms?.includes(term) ?? false}
					onchange={(e) => {
						const next = e.currentTarget.checked
							? [...(course.terms ?? []), term]
							: course.terms?.filter((t) => t !== term);
						course.terms = next?.length ? next : undefined;
					}}
				/>
				{term}
			</label>
		{/each}
	</div>
</details>
