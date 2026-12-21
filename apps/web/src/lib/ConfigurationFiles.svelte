<script lang="ts">
	import { enhance } from '$app/forms';
	import { untrack } from 'svelte';
	import { applyTemplate, capture, parseTemplate } from './school-template';
	import { resolveConfig } from '@nicelion/oneroster-generator';
	import {
		districtConfig,
		type DistrictProfile,
		type PlanningDraft,
		type OfferingPlan,
		type CourseCatalog
	} from './district-profile';
	import { offeringCsv, readOfferings } from './offering-csv';

	let {
		templates,
		draft,
		district,
		index,
		plan,
		catalog,
		replace
	}: {
		draft: PlanningDraft;
		templates: { name: string; settings: string }[];
		district: DistrictProfile;
		index: number;
		plan: OfferingPlan;
		catalog: CourseCatalog;
		replace: (courses: OfferingPlan['courses']) => void;
	} = $props();
	let name = $state('');
	let selected = $state('');
	let imported = $state('');
	let targets = $state<string[]>([]);
	let percent = $state(0);
	let seed = $state(untrack(() => district.seed));
	let json = $derived(
		imported ||
			templates.find((t) => t.name === selected)?.settings ||
			JSON.stringify(capture(district.schools[index], plan, catalog, draft), null, 2)
	);
	let reviewed = $state('');
	let review = $state<ReturnType<typeof applyTemplate>>();
	function reset() {
		review = undefined;
		issue = '';
	}
	function preview() {
		reset();
		try {
			reviewed = json;
			review = applyTemplate(
				district,
				parseTemplate(json),
				targets,
				percent ? { percent, seed } : undefined
			);
		} catch (e) {
			issue = (e as Error).message;
		}
	}
	async function upload(input: HTMLInputElement) {
		const file = input.files?.[0];
		if (!file) return;
		input.value = '';
		reset();
		try {
			const content = await file.text();
			applyTemplate(district, parseTemplate(content), [district.schools[index].id!]);
			imported = content;
			selected = '';
			name = file.name.replace(/\.json$/i, '');
		} catch (e) {
			issue = (e as Error).message;
		}
	}
	let issue = $state('');
	let pending = $state<OfferingPlan['courses']>();
	function download(name: string, text: string) {
		const link = document.createElement('a');
		link.href = URL.createObjectURL(new Blob([text]));
		link.download = name;
		link.click();
		setTimeout(() => URL.revokeObjectURL(link.href), 1000);
	}
	async function read(input: HTMLInputElement) {
		const file = input.files?.[0];
		if (!file) return;
		input.value = '';
		pending = undefined;
		issue = '';
		try {
			const courses = readOfferings(await file.text());
			const result = resolveConfig(
				districtConfig({
					...district,
					courseCatalog: catalog,
					schools: district.schools.map((s, i) =>
						i === index ? { ...s, offerings: { ...plan, courses } } : s
					)
				})
			);
			if (!result.valid)
				throw Error(
					result.diagnostics
						.map((d) => {
							const row = /courses\[(\d+)\]/.exec(d.path ?? '');
							return (row ? 'Row ' + (Number(row[1]) + 2) : d.path) + ': ' + d.message;
						})
						.join('\n')
				);
			pending = courses;
		} catch (e) {
			issue = (e as Error).message;
		}
	}
</script>

<details class="my-5 rounded-xl border border-slate-200 bg-white p-4 text-sm">
	<summary class="cursor-pointer font-semibold">Configuration files</summary>
	<section class="mt-4 space-y-3 border-b border-slate-200 pb-4">
		<h3 class="font-semibold">School templates</h3>
		<p>
			Reuse grades, offerings, catalog definitions and enrollment rules. Each school keeps its own
			name, IDs and people.
		</p>
		<div class="flex flex-wrap items-end gap-3">
			<label>
				Saved template<select
					class="form-input"
					bind:value={selected}
					onchange={(e) => {
						reset();
						imported = '';
						name = e.currentTarget.value;
					}}
				>
					<option value="">{imported ? 'Imported JSON' : 'Current editor'}</option>
					{#each templates as item (item.name)}<option value={item.name}>{item.name}</option>{/each}
				</select>
			</label>
			<label>
				Import JSON <input
					class="block w-full max-w-60"
					type="file"
					accept=".json"
					onchange={(e) => upload(e.currentTarget)}
				/>
			</label>
			<button class="secondary-button" onclick={() => download('school-template.json', json)}>
				Export JSON
			</button>
			{#if imported}<button
					class="secondary-button"
					onclick={() => {
						imported = '';
						name = '';
						reset();
					}}
				>
					Discard JSON
				</button>{/if}
		</div>
		<form
			method="POST"
			action="?/template"
			class="flex flex-wrap items-end gap-3"
			use:enhance={({ formData, submitter }) => {
				let title = name.trim();
				if (submitter?.id === 'duplicate') {
					title = selected + ' copy';
					let suffix = 2;
					while (templates.some((t) => t.name === title)) title = selected + ' copy ' + suffix++;
				}
				formData.set('name', title);
				reset();
				return async ({ result, update }) => {
					if (result.type === 'failure') {
						issue = String(result.data?.error);
						return;
					}
					await update({ reset: false });
					name = selected = title;
					imported = '';
				};
			}}
		>
			<input type="hidden" name="template" value={json} />
			<label>Template name<input class="form-input" bind:value={name} required /></label>
			<button class="secondary-button" disabled={!name.trim()}>Save school template</button>
			<button id="duplicate" disabled={!selected} class="secondary-button">
				Duplicate template
			</button>
		</form>
		<form
			method="POST"
			action="?/template"
			class="space-y-3"
			use:enhance={({ cancel }) => {
				if (!review || reviewed !== json) cancel();
			}}
		>
			<input type="hidden" name="template" value={json} />
			<fieldset class="flex flex-wrap items-center gap-3">
				<legend class="mb-2 font-medium">Destination schools</legend>
				{#each district.schools as school (school.id)}
					<label>
						<input
							type="checkbox"
							name="targets"
							value={school.id}
							bind:group={targets}
							onchange={reset}
						/>
						Apply to {school.name}
					</label>
				{/each}
			</fieldset>
			<div class="flex flex-wrap items-end gap-3">
				<label>
					Variation percent<input
						class="form-input"
						name="percent"
						type="number"
						min="0"
						max="100"
						bind:value={percent}
						oninput={reset}
					/>
				</label>
				<label>
					Variation seed<input
						class="form-input"
						name="seed"
						type="number"
						min="0"
						bind:value={seed}
						oninput={reset}
					/>
				</label>
				<button type="button" class="secondary-button" onclick={preview}>Preview template</button>
			</div>
			<p>
				Variation adjusts preset populations and recommended sections. Set to zero to copy counts.
			</p>
			{#if review && reviewed === json}
				<section aria-label="Template impact" class="space-y-2 rounded-lg bg-teal-50 p-3">
					<strong>Replace saved course settings and switch to course-driven generation</strong>
					{#each review.impact as school (school)}
						<p>
							{school.name} · {school.students} students · {school.courses} offerings · {school.classes}
							sections
						</p>
					{/each}
					<p class="max-h-32 overflow-auto">
						{review.titles.join(', ')}
					</p>
					<p>
						Applying saves these schools and leaves this editor. Other unsaved edits will be lost.
					</p>
					<button class="primary-button">Apply template</button>
					<button type="button" class="secondary-button" onclick={reset}>Cancel preview</button>
				</section>
			{/if}
		</form>
	</section>
	<section class="mt-4 space-y-3">
		<h3 class="font-semibold">Offering CSV</h3>
		<p>
			These files configure this school, separate from OneRoster exports. Keep settingsId stable for
			population and enrollment rules. Separate grades and subjects with | and preserve leading
			zeros.
		</p>
		<div class="flex flex-wrap items-center gap-3">
			<button
				class="secondary-button"
				onclick={() => download('offering-template.csv', offeringCsv([]))}
			>
				Download CSV template
			</button>
			<button
				class="secondary-button"
				onclick={() => download('offerings.csv', offeringCsv(plan.courses))}
			>
				Export offerings CSV
			</button>
			<label>
				Import offerings CSV <input
					type="file"
					accept=".csv"
					onchange={(e) => read(e.currentTarget)}
				/>
			</label>
		</div>
		{#if pending}
			{@const courses = pending}
			<section aria-label="Import preview" class="space-y-3 rounded-lg bg-teal-50 p-3">
				<strong>Replace {plan.courses.length} offerings with {courses.length}</strong>
				<ol class="max-h-56 overflow-auto">
					{#each courses as course, i (course.settingsId)}<li>
							Row {i + 2} · {course.title ??
								catalog.find((entry) => entry.settingsId === course.catalogId)?.title} · {course.sections ??
								'automatic'} sections · {course.grades?.join(', ') ?? 'Default grades'}
						</li>{/each}
				</ol>
				<p>Review the changes in the editor, then save offerings.</p>
				<button
					class="primary-button"
					onclick={() => {
						replace(courses);
						pending = undefined;
					}}
				>
					Use imported offerings
				</button>
				<button class="secondary-button" onclick={() => (pending = undefined)}>
					Cancel import
				</button>
			</section>
		{/if}
	</section>
	{#if issue}<p class="mt-3 whitespace-pre-line text-red-800" role="alert">{issue}</p>{/if}
</details>
