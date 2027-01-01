<script lang="ts">
	import { parseCourseSubjects, type SchoolPlanning } from './district-profile';
	import type { Offering } from './offering-plan';
	let {
		school = $bindable(),
		grades,
		courses,
		name
	}: {
		school: SchoolPlanning;
		grades: string[];
		courses: Offering[];
		name: (c: Offering) => string;
	} = $props();
	function addProgram() {
		school.studentPrograms ??= [];
		school.studentPrograms.push({
			settingsId: Math.max(-1, ...school.studentPrograms.map((p) => p.settingsId)) + 1,
			rules: [{ grade: grades[0], require: [courses[0].settingsId!] }]
		});
	}
	function placement() {
		return { courseIndex: 0, courseSettingsId: courses[0].settingsId, sectionIndex: 0 };
	}
	function setLoad(grade: string, enabled: boolean) {
		if (enabled) {
			school.courseLoads ??= {};
			school.courseLoads[grade] = { min: 0, target: courses.length, max: courses.length };
		} else if (school.courseLoads) {
			delete school.courseLoads[grade];
			if (!Object.keys(school.courseLoads).length) school.courseLoads = undefined;
		}
	}
</script>

<details class="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
	<summary class="cursor-pointer font-semibold">Student programs and placements</summary>
	<p>
		Leave course loads unchecked to derive them from enrollment requirements. Student and section
		indexes start at 0.
	</p>
	{#each grades as grade (grade)}
		{@const load = school.courseLoads?.[grade]}
		<div class="grid items-center gap-2 sm:grid-cols-4">
			<label>
				<input
					type="checkbox"
					checked={!!load}
					onchange={(e) => setLoad(grade, e.currentTarget.checked)}
				/>
				Set course load for {grade}
			</label>
			{#if load}
				<label>
					Minimum courses<input
						class="form-input"
						type="number"
						min="0"
						required
						bind:value={load.min}
					/>
				</label>
				<label>
					Target courses<input
						class="form-input"
						type="number"
						min="0"
						required
						bind:value={load.target}
					/>
				</label>
				<label>
					Maximum courses<input
						class="form-input"
						type="number"
						min="0"
						required
						bind:value={load.max}
					/>
				</label>
			{/if}
		</div>
	{/each}
	{#each school.studentPrograms ?? [] as program, i (program.settingsId)}
		<fieldset class="min-w-0 space-y-2 rounded-lg bg-slate-50 p-3">
			<legend class="font-semibold">Program {program.settingsId}</legend>
			<div class="grid gap-2 sm:grid-cols-2">
				<label>
					Student indexes<input
						class="form-input"
						placeholder="0, 3, 5"
						value={program.studentIndexes?.join(', ') ?? ''}
						onchange={(e) =>
							(program.studentIndexes = parseCourseSubjects(e.currentTarget.value).map(Number))}
					/>
				</label>
				<label>
					Additional participation rate<input
						class="form-input"
						type="number"
						min="0"
						max="1"
						step="any"
						bind:value={program.participationRate}
					/>
				</label>
			</div>
			{#each program.rules as rule, j (j)}
				<div class="grid gap-2 sm:grid-cols-4">
					<label>
						Program grade<select class="form-input" bind:value={rule.grade}>
							{#each grades as grade (grade)}<option>{grade}</option>{/each}
						</select>
					</label>
					{#each ['require', 'prefer', 'exclude'] as key (key)}
						{@const field = key as 'require' | 'prefer' | 'exclude'}
						<label class="capitalize">
							{key}<select class="form-input min-h-24" multiple bind:value={rule[field]}>
								{#each courses as c (c.settingsId)}<option value={c.settingsId}>
										{name(c)}
									</option>{/each}
							</select>
						</label>
					{/each}
				</div>
				{#if program.rules.length > 1}<button
						type="button"
						class="secondary-button"
						onclick={() => program.rules.splice(j, 1)}
					>
						Remove grade rule
					</button>{/if}
			{/each}
			<button
				type="button"
				class="secondary-button"
				onclick={() => program.rules.push({ grade: grades[0] })}
			>
				Add grade rule
			</button>
			<button
				type="button"
				class="secondary-button"
				onclick={() => school.studentPrograms?.splice(i, 1)}
			>
				Remove program
			</button>
		</fieldset>
	{/each}
	<button type="button" class="secondary-button" disabled={!courses.length} onclick={addProgram}>
		Add program
	</button>
	{#each school.placementLocks ?? [] as pin, i (i)}
		<div class="space-y-2 rounded-lg bg-slate-50 p-3">
			<label>
				Pinned student<input
					class="form-input"
					min="0"
					type="number"
					required
					bind:value={pin.index}
				/>
			</label>
			{#each pin.enrollments as seat, j (j)}
				<div class="grid items-end gap-2 sm:grid-cols-3">
					<label>
						Course<select class="form-input" bind:value={seat.courseSettingsId}>
							{#each courses as c (c.settingsId)}<option value={c.settingsId}>
									{name(c)}
								</option>{/each}
						</select>
					</label>
					<label>
						Section index<input
							class="form-input"
							type="number"
							min="0"
							required
							bind:value={seat.sectionIndex}
						/>
					</label>
					<button
						type="button"
						class="secondary-button"
						onclick={() => pin.enrollments.splice(j, 1)}
					>
						Remove placement
					</button>
				</div>
			{/each}
			<button
				type="button"
				class="secondary-button"
				disabled={!courses.length}
				onclick={() => pin.enrollments.push(placement())}
			>
				Add placement
			</button>
			<button
				type="button"
				class="secondary-button"
				onclick={() => school.placementLocks?.splice(i, 1)}
			>
				Unpin schedule
			</button>
		</div>
	{/each}
	<button
		type="button"
		class="secondary-button"
		disabled={!courses.length}
		onclick={() => {
			school.placementLocks ??= [];
			school.placementLocks.push({
				index: school.placementLocks.length,
				enrollments: [placement()]
			});
		}}
	>
		Pin schedule
	</button>
</details>
