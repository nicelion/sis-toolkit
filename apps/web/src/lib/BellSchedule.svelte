<script lang="ts">
	import { parseCourseSubjects, type SchoolPlanning } from './district-profile';
	let { school = $bindable() }: { school: SchoolPlanning } = $props();
	let schedule = $derived(school.bellSchedule);
</script>

{#if schedule}
	<div class="space-y-2 rounded-lg bg-slate-50 p-3">
		<p>
			Enter days separated by commas. Monday is 1. Set the school year and terms in the district
			calendar.
		</p>
		<div class="grid gap-2 sm:grid-cols-3">
			<label>
				Rotation days<input
					class="form-input"
					placeholder="A, B"
					value={schedule.cycle?.join(', ') ?? ''}
					onchange={(e) =>
						(schedule.cycle = e.currentTarget.value.trim()
							? parseCourseSubjects(e.currentTarget.value)
							: undefined)}
				/>
			</label>
			<label>
				Instructional weekdays<input
					class="form-input"
					placeholder="1, 2, 3, 4, 5"
					value={schedule.weekdays?.join(', ') ?? ''}
					onchange={(e) =>
						(schedule.weekdays = e.currentTarget.value.trim()
							? parseCourseSubjects(e.currentTarget.value).map(Number)
							: undefined)}
				/>
			</label>
			<label>
				Closures<input
					class="form-input"
					placeholder="YYYY-MM-DD"
					value={schedule.closedDates?.join(', ') ?? ''}
					onchange={(e) => (schedule.closedDates = parseCourseSubjects(e.currentTarget.value))}
				/>
			</label>
		</div>
		{#each schedule.bells as bell, i (i)}
			<div class="grid items-end gap-2 sm:grid-cols-4">
				{#if 'period' in bell}<label>
						Period<input class="form-input" required bind:value={bell.period} />
					</label>{:else}<label>
						Break<input class="form-input" required bind:value={bell.break} />
					</label>{/if}
				{#each ['start', 'end'] as key (key)}
					{@const field = key as 'start' | 'end'}
					<label>
						{key === 'start' ? 'Start' : 'End'}<input
							type="time"
							class="form-input"
							value={bell[field] ?? ''}
							onchange={(e) => (bell[field] = e.currentTarget.value || undefined)}
						/>
					</label>
				{/each}
				<button type="button" class="secondary-button" onclick={() => schedule?.bells.splice(i, 1)}>
					Remove bell
				</button>
			</div>
		{/each}
		<button
			type="button"
			class="secondary-button"
			onclick={() => schedule?.bells.push({ period: schedule.bells.length + 1 })}
		>
			Add period
		</button>
		<button
			type="button"
			class="secondary-button"
			onclick={() => schedule?.bells.push({ break: 'Lunch' })}
		>
			Add break
		</button>
		<button
			type="button"
			class="secondary-button"
			onclick={() => (school.bellSchedule = undefined)}
		>
			Clear bells
		</button>
	</div>
{:else}
	<button
		type="button"
		class="secondary-button"
		onclick={() =>
			(school.bellSchedule = {
				bells: Array.from({ length: Math.min(24, school.periodsPerDay ?? 8) }, (_, i) => ({
					period: i + 1
				}))
			})}
	>
		Set up bells
	</button>
{/if}
