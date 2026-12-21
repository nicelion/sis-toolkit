<script lang="ts">
	import CapacityFix from './CapacityFix.svelte';
	import StudentPrograms from './StudentPrograms.svelte';
	import Staffing from './Staffing.svelte';
	import CourseGrouping from './CourseGrouping.svelte';
	import type { PlanningDraft } from './district-profile';
	import ConfigurationFiles from './ConfigurationFiles.svelte';
	import { enhance } from '$app/forms';
	import { tick, untrack } from 'svelte';
	import {
		type GeneratorDiagnostic,
		listScedCourses,
		resolveConfig,
		previewGeneration
	} from '@nicelion/oneroster-generator';
	import {
		schoolConfig,
		districtConfig,
		expandTemplate,
		parseCourseSubjects,
		type DistrictProfile,
		type OfferingPlan,
		type CourseCatalog
	} from './district-profile';
	import {
		applyCapacityChange,
		offeringField,
		type Offering,
		toggleSource,
		setRequirement
	} from './offering-plan';

	let {
		district,
		index,
		locked,
		templates,
		error
	}: {
		templates: { name: string; settings: string }[];
		district: DistrictProfile;
		index: number;
		locked: boolean;
		error?: string;
	} = $props();
	const school = untrack(() => district.schools[index]);
	const base = untrack(() => schoolConfig(school, index, false));
	const template = untrack(() => expandTemplate(school, index));
	const fallback = template.valid ? (template.data.school.populationSources ?? []) : [];
	const grades = base.grades ?? [];
	let plan = $state<OfferingPlan>(
		structuredClone({
			courses: base.courses ?? [],
			populationSources: base.populationSources ?? [],
			enrollmentRequirements: base.enrollmentRequirements ?? []
		})
	);
	let catalog = $state<CourseCatalog>(untrack(() => structuredClone(district.courseCatalog ?? [])));
	let title = $state('');
	let subjects = $state('');
	let category = $state('');
	let defaults = $state<string[]>([]);
	let filter = $state('');
	let query = $state('');
	let bulk = $state<number>();
	let detail = $state<number>();
	const sced = listScedCourses(grades);
	let suggestions = $derived(
		query.trim()
			? sced
					.filter((c) =>
						(c.code + ' ' + c.title).toLowerCase().includes(query.trim().toLowerCase())
					)
					.slice(0, 12)
			: []
	);
	function next(items: { settingsId?: number }[]) {
		return Math.max(-1, ...items.map((c) => c.settingsId ?? -1)) + 1;
	}
	let nextCourseId = $state(Math.max(school.nextCourseId ?? 0, next(base.courses ?? [])));
	function create() {
		catalog.push({
			settingsId: next(catalog),
			title: title.trim(),
			subjects: parseCourseSubjects(subjects),
			instructionalCategory: category.trim() || undefined,
			grades: defaults.length ? [...defaults] : undefined
		});
		title = subjects = category = '';
		defaults = [];
	}
	function definition(id?: number) {
		return catalog.find((c) => c.settingsId === id);
	}
	function name(c: Offering) {
		return c.title ?? definition(c.catalogId)?.title ?? '';
	}
	function eligible(c: Offering) {
		return c.grades ?? definition(c.catalogId)?.grades ?? grades;
	}
	let visible = $derived(
		plan.courses.filter((c) =>
			[
				name(c),
				c.scedCode,
				...(c.subjects ?? definition(c.catalogId)?.subjects ?? []),
				...eligible(c)
			]
				.join(' ')
				.toLowerCase()
				.includes(filter.trim().toLowerCase())
		)
	);
	let draft = $state<PlanningDraft>(
		untrack(() =>
			structuredClone({
				school: { staffing: base.staffing, periodsPerDay: base.periodsPerDay, ...school.planning },
				teachers: school.counts.teachersPerSchool,
				overrides: school.overrides,
				scheduling: district.scheduling,
				visitingStudents: district.visitingStudents,
				strictWarnings: district.strictWarnings,
				sharedTeachers: district.sharedTeachers
			})
		)
	);
	let config = $derived(
		districtConfig({
			...district,
			scheduling: draft.scheduling,
			visitingStudents: draft.visitingStudents,
			strictWarnings: draft.strictWarnings,
			sharedTeachers: draft.sharedTeachers,
			courseCatalog: catalog,
			schools: district.schools.map((s, i) =>
				i === index
					? {
							...s,
							offerings: plan,
							planning: draft.school,
							overrides: draft.overrides,
							counts: { ...s.counts, teachersPerSchool: draft.teachers }
						}
					: s
			)
		})
	);
	let preview = $derived(resolveConfig(config));
	let resolved = $derived(preview.valid ? preview.data.schools[index] : undefined);
	let review = $derived(detail === undefined ? undefined : previewGeneration(config));
	let schedule = $derived(review?.valid ? review.data.schedules[index] : undefined);
	let ordered = $derived([...plan.courses].sort((a, b) => a.settingsId! - b.settingsId!));
	function affected(path?: string) {
		const match = path?.match(/courses\[(\d+)\]/);
		return match ? ordered[Number(match[1])]?.settingsId : undefined;
	}
	async function focus(id?: number, field = 'title') {
		filter = '';
		await tick();
		const input = document.getElementById(id === undefined ? 'sources' : field + '-' + id);
		const details = input?.closest('details');
		if (details) details.open = true;
		input?.focus();
	}
	function add(c: Offering = {}, duplicate = false) {
		const id = nextCourseId++;
		plan.courses.push({ sections: 1, ...c, settingsId: id });
		if (!duplicate) void focus(id);
	}
	function removeGrade(c: Offering, grade: string) {
		const id = c.settingsId!;
		if (
			plan.populationSources.some(
				(s) => s.grade === grade && 'courseSettingsIds' in s && s.courseSettingsIds.includes(id)
			)
		)
			toggleSource(plan, id, grade, fallback);
		setRequirement(plan, id, grade, '');
		if (c.gradeWeights) delete c.gradeWeights[grade];
		if (c.gradeAllocations) {
			delete c.gradeAllocations[grade];
			if (!Object.keys(c.gradeAllocations).length) delete c.gradeAllocations;
		}
	}
	function setSize(c: Offering, kind: string) {
		c.classSize =
			kind === 'exact'
				? { exact: 25 }
				: kind === 'target'
					? { target: 25 }
					: kind === 'range'
						? { min: 20, max: 30 }
						: undefined;
	}
</script>

{#if !locked}<ConfigurationFiles
		{templates}
		{draft}
		{district}
		{index}
		{plan}
		{catalog}
		replace={(courses: Offering[]) => {
			plan.courses = courses;
			nextCourseId = Math.max(nextCourseId, next(courses));
			detail = undefined;
			filter = '';
		}}
	/>{/if}
<form method="POST" action="?/offerings" use:enhance class="mt-6 space-y-4 text-sm">
	<input type="hidden" name="planning" value={JSON.stringify(draft)} />
	<input type="hidden" name="nextCourseId" value={nextCourseId} />
	<input type="hidden" name="plan" value={JSON.stringify(plan)} />
	<input type="hidden" name="catalog" value={JSON.stringify(catalog)} />
	<div class="flex flex-wrap items-center justify-between gap-3">
		<h2 class="text-xl font-semibold">Course offerings</h2>
		{#if locked}Baseline generated · read only{:else}<button class="primary-button">
				Save offerings
			</button>{/if}
	</div>
	{#if error}<p class="rounded-lg bg-red-50 p-3 text-red-900" role="alert">{error}</p>{/if}
	<section
		id="sources"
		tabindex="-1"
		aria-label="School totals"
		aria-live="polite"
		class="rounded-xl bg-teal-950 p-4 text-white"
	>
		{#if resolved}
			<strong class="text-base">
				{resolved.counts.students} students · {resolved.counts.classes} sections
			</strong>
			<div class="mt-2 flex flex-wrap gap-2">
				{#each resolved.population?.totals ?? [] as total (total.grade)}
					<span class="rounded bg-teal-900 px-2 py-1">
						Grade {total.grade} · {total.students} · {total.contributions
							.map((v) => name(plan.courses.find((c) => c.settingsId === v.courseSettingsId)!))
							.join(' + ') || 'Classrooms'}
					</span>
				{/each}
			</div>
		{:else}
			{#each preview.diagnostics as d, i (i)}
				{@const id = d.courseSettingsId ?? affected(d.path)}
				<button
					type="button"
					class="block text-left text-amber-100 underline"
					onclick={() => focus(id, offeringField(d.path))}
				>
					Error · {d.message} →
				</button>
				{#if !locked && d.proposedChanges && d.path?.startsWith('schools[' + index + '].')}
					<CapacityFix
						{config}
						{index}
						diagnostic={d}
						apply={(change: NonNullable<GeneratorDiagnostic['proposedChanges']>[number]) => {
							applyCapacityChange(draft.school, plan.courses, d.courseSettingsId, change);
						}}
					/>
				{/if}
			{/each}
		{/if}
		<p class="mt-2 text-teal-100">
			Select one course or a group per grade to replace the classroom total. Allocate all seats for
			a mixed-grade source.
		</p>
	</section>
	<fieldset disabled={locked} class="min-w-0 space-y-3">
		<StudentPrograms bind:school={draft.school} {grades} courses={plan.courses} {name} />
		<Staffing {name} bind:draft {config} {index} />
		<section class="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
			<h3 class="font-semibold">District catalog</h3>
			<div class="grid items-end gap-3 sm:grid-cols-3">
				<label>New district course<input class="form-input" bind:value={title} /></label>
				<label>
					Default subjects<input
						class="form-input"
						bind:value={subjects}
						placeholder="Separate with commas"
					/>
				</label>
				<label>Default category<input class="form-input" bind:value={category} /></label>
			</div>
			<div class="flex flex-wrap items-center gap-3">
				Default grades (blank for all)
				{#each grades as grade (grade)}
					<label><input type="checkbox" value={grade} bind:group={defaults} /> {grade}</label>
				{/each}
				<button type="button" class="secondary-button" disabled={!title.trim()} onclick={create}>
					Create district course
				</button>
			</div>
			<div class="flex flex-wrap gap-2">
				{#each catalog as entry (entry.settingsId)}
					<button
						type="button"
						class="secondary-button"
						onclick={() => add({ catalogId: entry.settingsId })}
					>
						Offer {entry.title}
					</button>
				{/each}
			</div>
			<div class="flex flex-wrap items-end gap-3 border-t border-slate-200 pt-3">
				<label class="grow">
					SCED suggestions<input
						class="form-input"
						type="search"
						placeholder="Search by code or title"
						bind:value={query}
					/>
				</label>
				<button type="button" class="secondary-button" onclick={() => add()}>
					Add local course
				</button>
			</div>
			{#if query}
				{#each suggestions as s (s.code)}
					<button
						type="button"
						class="block text-left font-medium text-teal-800 hover:underline"
						onclick={() => {
							add({ title: s.title, subjects: [s.subject], scedCode: s.code });
							query = '';
						}}
					>
						+ {s.code} · {s.title}
					</button>
				{:else}No matching courses{/each}
			{/if}
		</section>
		<div class="flex flex-wrap items-end gap-3 py-2">
			<label class="grow">
				Filter offerings<input
					class="form-input"
					type="search"
					bind:value={filter}
					placeholder="Title, subject, grade or code"
				/>
			</label>
			<label class="w-32">
				Bulk sections<input class="form-input" type="number" min="1" bind:value={bulk} />
			</label>
			<button
				class="secondary-button"
				disabled={!bulk || bulk < 1 || !Number.isInteger(bulk) || !visible.length}
				type="button"
				onclick={() => {
					for (const c of visible) c.sections = bulk;
					bulk = undefined;
				}}
			>
				Apply to {visible.length} offerings
			</button>
		</div>
		{#each visible as course (course.settingsId)}
			{@const id = course.settingsId!}
			{@const entry = definition(course.catalogId)}
			{@const size = course.classSize}
			{@const problem = preview.diagnostics.some(
				(d) => (d.courseSettingsId ?? affected(d.path)) === id
			)}
			<fieldset
				aria-label={name(course) || 'Local course'}
				class="min-w-0 space-y-3 rounded-xl border bg-white p-4 {problem
					? 'border-red-500'
					: 'border-slate-200'}"
			>
				<div class="flex flex-wrap items-center gap-3">
					<span class="mr-auto rounded bg-slate-100 px-2 py-1 text-xs font-medium">
						{entry
							? 'District · ' + entry.title
							: course.scedCode
								? 'SCED · ' + course.scedCode
								: 'School course'}
					</span>
					{#if entry}<button
							type="button"
							class="text-teal-800"
							onclick={() => {
								delete course.title;
								delete course.subjects;
								delete course.instructionalCategory;
								delete course.grades;
							}}
						>
							Restore definition
						</button>{/if}
					<button
						type="button"
						class="font-medium text-teal-800"
						onclick={() => add({ ...$state.snapshot(course), title: name(course) + ' copy' }, true)}
					>
						Duplicate
					</button>
					<button
						type="button"
						class="text-red-800"
						onclick={() => {
							grades.forEach((g) => removeGrade(course, g));
							plan.courses = plan.courses.filter((c) => c !== course);
						}}
					>
						Remove
					</button>
				</div>
				<div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
					<label class="sm:col-span-2">
						Course title<input
							id={'title-' + id}
							class="form-input"
							required
							value={name(course)}
							oninput={(e) => (course.title = e.currentTarget.value)}
						/>
					</label>
					<label>
						Subjects<input
							id={'subjects-' + id}
							class="form-input"
							value={(course.subjects ?? entry?.subjects ?? []).join(', ')}
							onchange={(e) => (course.subjects = parseCourseSubjects(e.currentTarget.value))}
						/>
					</label>
					<label>
						Instructional category<input
							id={'instructionalCategory-' + id}
							class="form-input"
							value={course.instructionalCategory ?? entry?.instructionalCategory ?? ''}
							onchange={(e) =>
								(course.instructionalCategory = e.currentTarget.value.trim() || undefined)}
						/>
					</label>
					<label>
						Sections<input
							id={'sections-' + id}
							class="form-input"
							required
							min="1"
							type="number"
							bind:value={course.sections}
						/>
					</label>
					<label>
						Size rule<select
							id={'classSize-' + id}
							class="form-input"
							value={!size
								? 'auto'
								: 'exact' in size
									? 'exact'
									: 'target' in size
										? 'target'
										: 'range'}
							onchange={(e) => setSize(course, e.currentTarget.value)}
						>
							<option value="auto">Automatic</option><option value="exact">Exact</option><option
								value="target"
							>
								Target
							</option><option value="range">Range</option>
						</select>
					</label>
					{#if size}
						{#if 'exact' in size}<label>
								Exact size<input
									type="number"
									class="form-input"
									min="1"
									required
									bind:value={size.exact}
								/>
							</label>
						{:else if 'target' in size}<label>
								Target size<input
									type="number"
									class="form-input"
									min="1"
									required
									bind:value={size.target}
								/>
							</label>
						{:else}
							<label>
								Minimum<input
									type="number"
									class="form-input"
									min="1"
									required
									bind:value={size.min}
								/>
							</label>
							<label>
								Maximum<input
									type="number"
									class="form-input"
									min={size.min}
									required
									bind:value={size.max}
								/>
							</label>
						{/if}
					{/if}
				</div>
				<div class="flex flex-wrap gap-3">
					Eligible grades
					{#each grades as grade, i (grade)}
						<label>
							<input
								id={i === 0 ? 'grades-' + id : undefined}
								type="checkbox"
								checked={eligible(course).includes(grade)}
								onchange={(e) => {
									if (!e.currentTarget.checked) removeGrade(course, grade);
									course.grades = e.currentTarget.checked
										? [...eligible(course), grade]
										: eligible(course).filter((g) => g !== grade);
								}}
							/>
							{grade}
						</label>
					{/each}
				</div>
				{#each eligible(course) as grade, i (grade)}
					{@const source = plan.populationSources.find((s) => s.grade === grade)}
					{@const rule = plan.enrollmentRequirements.find(
						(r) => r.grade === grade && r.courseSettingsIds.includes(id)
					)}
					<div class="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-2">
						<strong>{grade}</strong>
						<label>
							<input
								type="checkbox"
								aria-label={'Population source for ' + grade}
								disabled={!source || locked}
								checked={!!source &&
									'courseSettingsIds' in source &&
									source.courseSettingsIds.includes(id)}
								onchange={() => toggleSource(plan, id, grade, fallback)}
							/> Population source
						</label>
						<select
							class="mt-0 form-input max-w-48"
							aria-label={'Requirement for ' + grade}
							value={rule?.kind.startsWith('choose')
								? String(plan.enrollmentRequirements.indexOf(rule))
								: (rule?.kind ?? '')}
							onchange={(e) => setRequirement(plan, id, grade, e.currentTarget.value)}
						>
							<option value="">Automatic</option><option value="required">Required</option><option
								value="optional"
							>
								Optional
							</option>
							<option value="choose-one">New choose-one group</option><option
								value="choose-several"
							>
								New choose-several group
							</option>
							{#each plan.enrollmentRequirements as r, j (j)}
								{#if r.grade === grade && r.kind.startsWith('choose')}<option value={String(j)}>
										{r.kind} · {r.courseSettingsIds
											.map((key) => name(plan.courses.find((c) => c.settingsId === key)!))
											.join(', ')}
									</option>{/if}
							{/each}
						</select>
						{#if rule?.kind === 'choose-several'}<label class="w-24">
								Choose<input class="form-input" type="number" min="1" bind:value={rule.count} />
							</label>{/if}
						{#if eligible(course).length > 1 || course.gradeAllocations}
							<label class="flex items-center gap-2">
								Seats for {grade}<input
									class="mt-0 form-input w-24"
									id={i === 0 ? 'allocation-' + id : undefined}
									type="number"
									min="0"
									placeholder="Auto"
									value={course.gradeAllocations?.[grade]}
									oninput={(e) => {
										const input = e.currentTarget;
										if (input.value)
											course.gradeAllocations = {
												...course.gradeAllocations,
												[grade]: input.valueAsNumber
											};
										else if (course.gradeAllocations) {
											delete course.gradeAllocations[grade];
											if (!Object.keys(course.gradeAllocations).length)
												delete course.gradeAllocations;
										}
									}}
								/>
							</label>
						{/if}
					</div>
				{/each}
				<CourseGrouping
					grades={eligible(course)}
					bind:course={plan.courses[plan.courses.indexOf(course)]}
					terms={district.calendar.terms.map((t) => t.title)}
				/>
				<button
					type="button"
					class="font-semibold text-teal-800"
					aria-expanded={detail === id}
					onclick={() => (detail = detail === id ? undefined : id)}
				>
					Section detail {detail === id ? '−' : '+'}
				</button>
				{#if detail === id}
					{@const position = resolved?.courses.findIndex((c) => c.settingsId === id) ?? -1}
					<div class="grid gap-2 rounded-lg bg-slate-50 p-3 sm:grid-cols-2">
						{#each schedule?.students[position] ?? [] as students, j (j)}
							<p>Section {j + 1} · {students.length} students</p>
						{:else}{review?.diagnostics[0]?.message ??
								'Check school settings to review sections.'}{/each}
					</div>
				{/if}
			</fieldset>
		{:else}<p>No matching offerings.</p>
		{/each}
	</fieldset>
</form>
