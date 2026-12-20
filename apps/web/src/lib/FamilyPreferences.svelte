<script lang="ts">
	import { untrack } from 'svelte';
	import { resolveConfig } from '@nicelion/oneroster-generator';
	import { familyPreferences, parseOverrides, type DistrictProfile } from './district-profile';
	let { initial }: { initial: DistrictProfile['familyOptions'] } = $props();
	const options = untrack(() => initial ?? {});
	const keys = Object.keys(familyPreferences) as (keyof typeof familyPreferences)[];
	let preset = $state(options.preset ?? 'realistic');
	let preferences = $state<Partial<Record<keyof typeof familyPreferences, number>>>(
		Object.fromEntries(
			keys.filter((key) => options[key] !== undefined).map((key) => [key, options[key]])
		)
	);
	const extra = Object.fromEntries(
		Object.entries(options).filter(
			([key]) => !(key in familyPreferences) && !['metadata', 'preset'].includes(key)
		)
	);
	let overrides = $state(Object.keys(extra).length ? JSON.stringify(extra, null, 2) : '');
	let ids = $state(options.metadata?.ids ?? false);
	let relationships = $state(options.metadata?.relationships ?? false);
	let defaults = $derived(resolveConfig({ families: { mode: 'realistic', preset } }));
	let resolved = $derived.by(() => {
		try {
			const custom = parseOverrides(overrides);
			const supplied = Object.fromEntries(
				Object.entries(preferences).filter(([, value]) => value !== undefined)
			);
			const families = {
				...custom,
				...supplied,
				mode: 'realistic',
				preset,
				metadata: ids || relationships ? { ids, relationships } : custom.metadata
			};
			// Reservations need the submitted schools and staff. Validate those on save.
			const preview = resolveConfig({ families: { ...families, explicit: undefined } });
			if (preview.valid) return { ...preview.data.families, explicit: custom.explicit };
		} catch {
			return;
		}
	});
</script>

<fieldset class="mt-5 border-t border-slate-200 pt-4">
	<legend class="pr-3 text-sm font-semibold">Family generation</legend>
	<label class="block max-w-sm text-sm font-medium">
		Family preset
		<select name="familyPreset" class="form-input" bind:value={preset}>
			<option value="realistic">Realistic</option>
			<option value="complex">Complex</option>
			<option value="minimal">Minimal</option>
		</select>
	</label>
	<p class="mt-2 text-sm text-slate-600">
		{#if preset === 'complex'}More blended families, shared adults, staff parents and cross-school
			siblings.
		{:else if preset === 'minimal'}One parent per child, without automatic sharing or staff parents.
		{:else}A mix of family sizes and compositions. Siblings usually attend the same school when
			eligible.{/if}
	</p>
	<details class="mt-3">
		<summary class="cursor-pointer text-sm font-medium">
			Preferences, limits and explicit families
		</summary>
		<p class="mt-2 text-sm text-slate-600">
			Enter probabilities from 0 to 1. Leave fields blank to use the preset. Limits apply to
			automatic families only.
		</p>
		<div class="mt-3 grid gap-3 sm:grid-cols-3">
			{#each keys as key (key)}
				{@const limit = key.startsWith('max')}
				<label class="text-sm">
					{familyPreferences[key]}
					<input
						type="number"
						class="form-input"
						name={'family.' + key}
						min={limit ? 1 : 0}
						max={limit ? undefined : 1}
						step={limit ? 1 : 'any'}
						placeholder={defaults.valid ? String(defaults.data.families?.[key]) : ''}
						bind:value={preferences[key]}
					/>
				</label>
			{/each}
		</div>
		<div class="my-4 flex flex-wrap gap-4 text-sm">
			<label>
				<input type="checkbox" name="family.ids" bind:checked={ids} /> Include family IDs in CSV metadata
			</label>
			<label>
				<input type="checkbox" name="family.relationships" bind:checked={relationships} /> Include relationships
				in CSV metadata
			</label>
		</div>
		<label class="block text-sm">
			Family overrides (JSON)
			<textarea
				class="form-input font-mono text-xs"
				name="familyOverrides"
				rows="6"
				bind:value={overrides}
				placeholder={'{"compositionWeights":{"singleParent":1},"explicit":[]}'}></textarea>
		</label>
		<p class="text-sm text-slate-600">
			Use explicit for reserved families. School indexes start at 0. Set staff IDs under school
			overrides. Reservations are checked on save.
		</p>
		<details class="mt-3">
			<summary class="cursor-pointer text-sm font-medium">Resolved family settings</summary>
			{#if resolved}
				<pre class="mt-2 max-h-80 overflow-auto rounded bg-slate-50 p-3 text-xs">{JSON.stringify(
						resolved,
						null,
						2
					)}</pre>
			{:else}
				<p class="text-sm text-red-800">Check the family overrides and preferences.</p>
			{/if}
		</details>
	</details>
</fieldset>
