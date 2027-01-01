<script lang="ts">
	import { additionalCourseSubjects, coreCourseSubjects } from './course-subjects';
	import { parseCourseSubjects } from './district-profile';

	let {
		label = 'Subjects',
		placeholder,
		value,
		existingSubjects = [],
		optional = false,
		readOnly = false,
		onChange
	}: {
		label?: string;
		placeholder?: string;
		value: string;
		existingSubjects?: readonly string[];
		optional?: boolean;
		readOnly?: boolean;
		onChange: (value: string) => void;
	} = $props();
	const descriptionId = $props.id();
	const predefined = new Set([...coreCourseSubjects, ...additionalCourseSubjects]);
	let selected = $derived(parseCourseSubjects(value));
	let legacy = $derived(
		[...new Set([...existingSubjects, ...selected])].filter((subject) => !predefined.has(subject))
	);

	function toggle(subject: string, checked: boolean) {
		const next = checked ? [...selected, subject] : selected.filter((item) => item !== subject);
		onChange(next.join(', '));
	}
</script>

{#snippet choices(options: readonly string[])}
	{#each options as subject (subject)}
		<label
			class="flex cursor-pointer items-start gap-2 rounded px-2 py-1.5 text-sm hover:bg-slate-50"
		>
			<input
				type="checkbox"
				class="mt-0.5 shrink-0 rounded border-slate-400 text-teal-800 focus:ring-teal-700"
				checked={selected.includes(subject)}
				onchange={(event) => toggle(subject, event.currentTarget.checked)}
			/>
			<span class="wrap-anywhere">{subject}</span>
		</label>
	{/each}
{/snippet}

<p class="text-sm font-medium">
	Subjects{#if optional}
		<span class="ml-1 font-normal text-slate-600">(optional)</span>{/if}
</p>
{#if readOnly}
	<input
		class="form-input"
		aria-label={label}
		{value}
		placeholder={placeholder || 'Automatic'}
		readonly
	/>
{:else}
	<input type="hidden" name="subjects" {value} />
	<details class="group/picker">
		<summary
			class="form-input flex cursor-pointer list-none items-center justify-between gap-2 border px-3 py-2 [&::-webkit-details-marker]:hidden"
			aria-label={label}
			aria-describedby={descriptionId}
		>
			<span id={descriptionId} class="truncate" class:text-slate-600={!selected.length}>
				{selected.length ? selected.join(', ') : placeholder || 'Select subjects'}
			</span>
			<span aria-hidden="true" class="shrink-0 text-slate-600 group-open/picker:rotate-180">▾</span>
		</summary>
		<fieldset class="mt-1 min-w-0 rounded-lg border border-slate-200 bg-white p-1">
			<legend class="sr-only">{label}</legend>
			{@render choices(coreCourseSubjects)}
			{#if legacy.length}
				<p class="mt-1 px-2 text-xs font-semibold text-slate-600">Previously saved</p>
				{@render choices(legacy)}
			{/if}
			<details>
				<summary class="cursor-pointer rounded px-2 py-1.5 text-sm font-medium text-teal-800">
					More subjects
				</summary>
				<div class="max-h-44 overflow-y-auto">
					{@render choices(additionalCourseSubjects)}
				</div>
			</details>
		</fieldset>
	</details>
{/if}
