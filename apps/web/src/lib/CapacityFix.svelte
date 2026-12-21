<script lang="ts">
	import {
		previewGeneration,
		type DistrictConfig,
		type GeneratorDiagnostic
	} from '@nicelion/oneroster-generator';
	type Change = NonNullable<GeneratorDiagnostic['proposedChanges']>[number];
	let {
		config,
		index,
		diagnostic,
		apply
	}: {
		config: DistrictConfig;
		index: number;
		diagnostic: GeneratorDiagnostic;
		apply: (change: Change) => void;
	} = $props();
	let selected = $state.raw<Change>();
	let proposal = $derived.by(() => {
		if (!selected || !diagnostic.proposedChanges?.includes(selected)) return;
		const copy = $state.snapshot(config);
		const school = copy.schools![index];
		const course = school.courses?.find((c) => c.settingsId === diagnostic.courseSettingsId);
		if (!course) return;
		if (selected.policy === 'add-sections') course.sections = selected.sections;
		else school.classSizePolicy = selected.policy;
		return previewGeneration(copy);
	});
	function label(change: Change) {
		if (change.policy === 'add-sections') return change.sections + ' sections';
		if (change.policy === 'overfill')
			return 'school-wide overfill (up to ' + change.largestClass + ' here)';
		return 'school-wide skip (' + change.unplaced + ' unplaced here)';
	}
</script>

<div class="my-3 flex flex-wrap gap-2">
	{#each diagnostic.proposedChanges ?? [] as change (change.policy)}
		<button type="button" class="secondary-button" onclick={() => (selected = change)}>
			Preview {label(change)}
		</button>
	{/each}
	{#if proposal && selected}
		<section
			aria-label="Proposed plan"
			aria-live="polite"
			class="w-full space-y-2 rounded-lg bg-teal-900 p-3"
		>
			{#if proposal.valid}
				<p>
					District · {proposal.data.counts.students} students · {proposal.data.counts.sections} sections
					· {proposal.data.counts.teachers} teachers
				</p>
			{/if}
			{#each proposal.diagnostics as d, i (i)}<p>{d.severity} · {d.message}</p>{/each}
			{#if proposal.valid}<button
					class="secondary-button"
					type="button"
					onclick={() => selected && apply(selected)}
				>
					Apply {label(selected)}
				</button>{/if}
			<button class="ml-2 underline" type="button" onclick={() => (selected = undefined)}>
				Dismiss
			</button>
		</section>
	{/if}
</div>
