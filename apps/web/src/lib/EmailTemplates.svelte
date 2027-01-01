<script lang="ts">
	import { untrack } from 'svelte';
	import { emailRoleKeys, emailRoles, type DistrictProfile } from './district-profile';
	import { previewEmail } from '@nicelion/oneroster-generator';
	import { emailTemplateVariables } from './email-template';

	let {
		initial,
		districtAbbreviation,
		schools
	}: {
		initial: DistrictProfile<string>['emailTemplates'];
		districtAbbreviation: string;
		schools: DistrictProfile<string>['schools'];
	} = $props();
	let templates = $state(untrack(() => ({ ...initial })));
	let selectedSchool = $state(0);
	let previewSchool = $derived(schools[selectedSchool] ? selectedSchool : 0);
	let sample = $derived({
		firstName: 'alex',
		lastName: 'rivera',
		districtAbbreviation,
		schoolAbbreviation: schools[previewSchool]?.abbreviation
	});
</script>

<fieldset class="border-t border-slate-200 pt-1">
	<legend class="pr-3 font-semibold">Email templates</legend>
	<div class="mt-3 rounded-lg bg-slate-50 p-4 text-sm">
		<h3 class="font-semibold">Available variables</h3>
		<dl class="mt-2 grid gap-2 sm:grid-cols-2">
			{#each Object.entries(emailTemplateVariables) as [key, label] (key)}
				<div>
					<dt class="inline font-mono text-xs text-teal-800">{'{' + key + '}'}</dt>
					<dd class="inline text-slate-600">{label}</dd>
				</div>
			{/each}
		</dl>
	</div>

	{#if schools.length > 1}
		<label class="mt-4 block max-w-xs text-sm font-medium">
			Preview school
			<select
				class="form-input"
				value={String(previewSchool)}
				onchange={(event) => (selectedSchool = Number(event.currentTarget.value))}
			>
				{#each schools as school, index (school)}
					<option value={String(index)}>{school.name.trim() || `School ${index + 1}`}</option>
				{/each}
			</select>
		</label>
	{/if}

	<div class="mt-4 grid gap-4 sm:grid-cols-2">
		{#each emailRoleKeys as role (role)}
			{@const template = templates[role]?.trim()}
			{@const preview = template
				? previewEmail({ template, ...sample, role, sourcedId: role + '-1', domain: 'example.edu' })
				: undefined}
			<div class="min-w-0">
				<label class="block text-sm font-medium">
					{emailRoles[role]} email template
					<input
						class="form-input"
						name="email.{role}"
						bind:value={templates[role]}
						placeholder={'{firstName}.{lastName}@example.test'}
						spellcheck="false"
					/>
				</label>
				{#if preview}
					<output
						class="mt-1.5 block text-sm wrap-anywhere text-slate-600"
						aria-label="{emailRoles[role]} email preview"
					>
						{#if preview.valid}
							Preview: <span class="font-mono text-xs">{preview.data}</span>
						{:else}
							{#each preview.diagnostics as diagnostic}
								<span class="block">{diagnostic.message}</span>
							{/each}
						{/if}
					</output>
				{/if}
			</div>
		{/each}
	</div>
</fieldset>
