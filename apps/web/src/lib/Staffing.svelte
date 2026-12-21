<script lang="ts">
	import BellSchedule from './BellSchedule.svelte';
	import TeacherPositions from './TeacherPositions.svelte';
	import type { Offering } from './offering-plan';
	const workload = {
		maxPeriodsPerDay: 'Maximum periods per day',
		maxPeriodsPerCycle: 'Maximum periods per cycle',
		minPlanningPeriodsPerDay: 'Daily planning periods',
		maxPreparations: 'Maximum preparations'
	};
	import { previewGeneration, type DistrictConfig } from '@nicelion/oneroster-generator';
	import { parseCourseSubjects, type PlanningDraft } from './district-profile';
	let {
		draft = $bindable(),
		config,
		index,
		name
	}: {
		name: (c: Offering) => string;
		draft: PlanningDraft;
		config: DistrictConfig;
		index: number;
	} = $props();
	let checked = $state.raw<DistrictConfig>();
	let result = $derived(checked === config ? previewGeneration(config) : undefined);
	let schools = $derived(config.schools!);
	function share() {
		const home = schools[index].settingsId!,
			host = schools.find((_, i) => i !== index)!.settingsId!;
		draft.sharedTeachers ??= [];
		draft.sharedTeachers.push({
			home: { schoolSettingsId: home, index: 0 },
			hosts: [{ schoolSettingsId: host, index: 0 }],
			scope: [home, host]
		});
	}
	function visit() {
		const host = schools[index];
		draft.visitingStudents ??= [];
		draft.visitingStudents.push({
			schoolSettingsId: schools.find((_, i) => i !== index)!.settingsId!,
			index: 0,
			hostSchoolSettingsId: host.settingsId!,
			enrollments: [{ courseSettingsId: host.courses![0].settingsId!, sectionIndex: 0 }]
		});
	}
</script>

<details class="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
	<summary class="cursor-pointer font-semibold">Staffing and schedule</summary>
	<div class="grid gap-3 sm:grid-cols-2">
		<label>
			Staffing mode<select class="form-input" bind:value={draft.school.staffing}>
				<option value="derived">Automatic by assignment</option><option value="explicit">
					Fixed positions
				</option>
			</select>
		</label>
		{#if draft.school.staffing === 'explicit'}<label>
				Teacher count<input
					class="form-input"
					required
					type="number"
					min="0"
					bind:value={draft.teachers}
				/>
			</label>{/if}
		<label>
			Scheduling level · whole district<select
				id="scheduling"
				class="form-input"
				value={draft.scheduling?.level ?? ''}
				onchange={(e) =>
					(draft.scheduling = e.currentTarget.value
						? {
								...draft.scheduling,
								level: e.currentTarget.value as NonNullable<DistrictConfig['scheduling']>['level']
							}
						: undefined)}
			>
				<option value="">Default</option><option value="roster-only">Roster only</option><option
					value="periods"
				>
					Periods
				</option><option value="master">Master schedule</option>
			</select>
		</label>
		<label>
			Periods per day<input
				id="periodsPerDay"
				type="number"
				min="1"
				class="form-input"
				bind:value={draft.school.periodsPerDay}
			/>
		</label>
		<label>
			Qualifications<select class="form-input" bind:value={draft.school.qualificationPolicy}>
				<option value={undefined}>Preferred</option><option value="strict">Strict</option><option
					value="unrestricted"
				>
					Unrestricted
				</option>
			</select>
		</label>
		<label>
			Sections per teacher<input
				class="form-input"
				min="1"
				type="number"
				bind:value={draft.school.maxClassesPerTeacher}
			/>
		</label>
		<label>
			Teacher capacity<select class="form-input" bind:value={draft.school.teacherCapacityPolicy}>
				<option value={undefined}>
					Default
				</option>{#each ['error', 'overload', 'skip', 'add-teachers'] as choice (choice)}<option
						value={choice}
					>
						{choice}
					</option>{/each}
			</select>
		</label>
		<label>
			Class capacity<select class="form-input" bind:value={draft.school.classSizePolicy}>
				<option value={undefined}>
					Default
				</option>{#each ['error', 'overfill', 'skip', 'add-sections'] as choice (choice)}<option
						value={choice}
					>
						{choice}
					</option>{/each}
			</select>
		</label>
		<label>
			Maximum class size<input
				id="maxClassSize"
				class="form-input"
				min="1"
				type="number"
				bind:value={draft.school.maxClassSize}
			/>
		</label>
		<label>
			Schedule conflicts<select class="form-input" bind:value={draft.school.scheduleConflictPolicy}>
				<option value={undefined}>
					Default
				</option>{#each ['error', 'add-periods', 'skip', 'add-sections', 'allow-conflicts'] as choice (choice)}<option
						value={choice}
					>
						{choice}
					</option>{/each}
			</select>
		</label>
		{#if draft.scheduling}<label>
				Search strategy<select class="form-input" bind:value={draft.scheduling.strategy}>
					<option value={undefined}>Balanced</option><option value="fast">Fast</option><option
						value="thorough"
					>
						Thorough
					</option>
				</select>
			</label>{/if}
		{#each Object.entries(workload) as [key, title] (key)}
			{@const field = key as keyof typeof workload}
			<label>
				{title}<input
					id={field}
					class="form-input"
					min="0"
					type="number"
					value={draft.school.teacherWorkload?.[field]}
					onchange={(e) => {
						const limits = {
							...draft.school.teacherWorkload,
							[field]: e.currentTarget.value ? e.currentTarget.valueAsNumber : undefined
						};
						draft.school.teacherWorkload = Object.values(limits).some((v) => v !== undefined)
							? limits
							: undefined;
					}}
				/>
			</label>
		{/each}
	</div>
	<label class="block">
		Block generation on warnings · district codes separated by commas
		<input
			class="form-input"
			placeholder="class_size_target, unqualified_teacher"
			value={draft.strictWarnings?.join(', ') ?? ''}
			onchange={(e) => (draft.strictWarnings = parseCourseSubjects(e.currentTarget.value))}
		/>
	</label>
	<p>
		Visiting students keep their primary school and take a seat here. Student positions start at 0.
	</p>
	{#each draft.visitingStudents ?? [] as visitor, i (i)}
		{#if visitor.hostSchoolSettingsId === schools[index].settingsId}
			<div class="grid gap-2 rounded-lg bg-slate-50 p-3 sm:grid-cols-2">
				<label>
					Primary school<select
						id={'visitingStudents-' + i}
						class="form-input"
						bind:value={visitor.schoolSettingsId}
					>
						{#each schools as school, j (school.settingsId)}{#if j !== index}<option
									value={school.settingsId}
								>
									{school.name}
								</option>{/if}{/each}
					</select>
				</label>
				<label>
					Visiting student position<input
						required
						type="number"
						min="0"
						class="form-input"
						bind:value={visitor.index}
					/>
				</label>
				{#each visitor.enrollments as seat, j (j)}
					<label>
						Host offering<select class="form-input" bind:value={seat.courseSettingsId}>
							{#each schools[index].courses ?? [] as course (course.settingsId)}<option
									value={course.settingsId}
								>
									{name(course)}
								</option>{/each}
						</select>
					</label>
					<label>
						Host section<input
							type="number"
							class="form-input"
							min="1"
							required
							value={seat.sectionIndex + 1}
							onchange={(e) => (seat.sectionIndex = e.currentTarget.valueAsNumber - 1)}
						/>
					</label>
					{#if visitor.enrollments.length > 1}<button
							class="secondary-button"
							type="button"
							onclick={() => visitor.enrollments.splice(j, 1)}
						>
							Remove seat
						</button>{/if}
				{/each}
				<button
					type="button"
					class="secondary-button"
					onclick={() =>
						visitor.enrollments.push({
							courseSettingsId: schools[index].courses![0].settingsId!,
							sectionIndex: 0
						})}
					disabled={!schools[index].courses?.length}
				>
					Add host seat
				</button>
				<button
					type="button"
					class="secondary-button"
					onclick={() => draft.visitingStudents?.splice(i, 1)}
				>
					Remove visit
				</button>
			</div>
		{/if}
	{/each}
	{#if schools.length > 1 && schools[index].courses?.length}<button
			type="button"
			class="secondary-button"
			onclick={visit}
		>
			Add visiting student
		</button>{/if}
	<BellSchedule bind:school={draft.school} />
	<TeacherPositions bind:draft courses={schools[index].courses ?? []} {name} />
	<p>
		Core teachers stay at one school unless you explicitly permit sharing. Teacher positions start
		at 0.
	</p>
	{#each draft.sharedTeachers ?? [] as link, i (i)}
		<div class="grid gap-2 rounded-lg bg-slate-50 p-3 sm:grid-cols-2">
			{#each [link.home, ...link.hosts] as slot, j (j)}
				<label>
					{j ? 'Host' : 'Home'} school<select
						class="form-input"
						bind:value={slot.schoolSettingsId}
						onchange={() => {
							if (link.scope !== 'district')
								link.scope = [link.home, ...link.hosts].map((s) => s.schoolSettingsId);
						}}
					>
						{#each schools as s (s.settingsId)}<option value={s.settingsId}>{s.name}</option>{/each}
					</select>
				</label>
				<label>
					Teacher position<input
						type="number"
						class="form-input"
						required
						min="0"
						bind:value={slot.index}
					/>
				</label>
			{/each}
			<label>
				Teaching scope<select
					id={'sharedTeachers-' + i}
					class="form-input"
					value={link.scope === 'district' ? 'district' : 'schools'}
					onchange={(e) =>
						(link.scope =
							e.currentTarget.value === 'district'
								? 'district'
								: [link.home, ...link.hosts].map((s) => s.schoolSettingsId))}
				>
					<option value="schools">Selected schools</option><option value="district">
						District
					</option>
				</select>
			</label>
			<label>
				Same-day travel in minutes<input
					type="number"
					class="form-input"
					min="0"
					placeholder="One school per day"
					bind:value={link.sameDayTravelMinutes}
				/>
			</label>
			<label><input type="checkbox" bind:checked={link.allowCore} /> Allow core sharing</label>
			<button
				class="secondary-button"
				type="button"
				onclick={() => draft.sharedTeachers?.splice(i, 1)}
			>
				Remove sharing
			</button>
		</div>
	{/each}
	{#if schools.length > 1}<button type="button" class="secondary-button" onclick={share}>
			Share teacher
		</button>{/if}
	<button type="button" class="secondary-button" onclick={() => (checked = config)}>
		Check district schedule
	</button>
	{#if result}<section
			aria-label="Schedule results"
			aria-live="polite"
			class="rounded-lg bg-slate-50 p-3"
		>
			{#if result.valid}{#each result.data.settings.schools as school (school.settingsId)}<p>
						{school.name} · {school.counts.teachers} teachers
					</p>{/each}{/if}
			{#each result.diagnostics as d, i (i)}<p class="break-words">
					{d.severity} · {d.path} · {d.message}
				</p>{/each}
		</section>{/if}
</details>
