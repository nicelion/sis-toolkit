<script lang="ts">
	import { afterNavigate } from '$app/navigation';
	afterNavigate(({ to }) => {
		const hash = to?.url.hash.slice(1);
		if (!hash) return;
		const field = document.getElementById(hash);
		const details = field?.closest('details');
		if (details) details.open = true;
		field?.focus();
	});
	import CourseList from '#lib/CourseList.svelte';
	import { listScedCourses } from '@nicelion/oneroster-generator';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import {
		previewClasses,
		parseCourseSubjects,
		type SchoolProfile
	} from '#lib/district-profile.js';
	import SubjectPicker from '#lib/SubjectPicker.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let districtUrl = $derived(resolve('/districts/[id]?settings', { id: data.districtId }));
	let courses = $derived(
		(form?.values?.courseDetails ?? data.courseDetails).map((course) => ({
			...course,
			custom: false,
			key: Symbol(),
			existingSubjects: parseCourseSubjects(course.subjects)
		}))
	);
	let target = $derived(form?.values?.target ?? String(data.defaultClassCount));
	let school = $derived(data.schools[data.schoolIndex]);
	let periodsPerDay = $derived(form?.values?.periodsPerDay ?? String(school.periodsPerDay ?? 8));
	let scheduleConflictPolicy = $derived(
		form?.values?.scheduleConflictPolicy ?? school.scheduleConflictPolicy ?? 'add-periods'
	);
	let maxClassesPerTeacher = $derived(
		form?.values?.maxClassesPerTeacher ?? String(school.maxClassesPerTeacher ?? '')
	);
	let teacherCapacityPolicy = $derived(
		form?.values?.teacherCapacityPolicy ?? school.teacherCapacityPolicy ?? ''
	);
	let maxClassSize = $derived(form?.values?.maxClassSize ?? String(school.maxClassSize ?? ''));
	let coursesPerStudent = $derived(
		form?.values?.coursesPerStudent ?? String(school.coursesPerStudent ?? '')
	);
	let classSizePolicy = $derived(
		form?.values?.classSizePolicy ?? school.classSizePolicy ?? 'error'
	);
	let preview = $derived.by(() => {
		const schools = [...data.schools];
		schools[data.schoolIndex] = {
			...school,
			periodsPerDay: periodsPerDay ? Number(periodsPerDay) : undefined,
			scheduleConflictPolicy: scheduleConflictPolicy as SchoolProfile['scheduleConflictPolicy'],
			maxClassesPerTeacher: maxClassesPerTeacher ? Number(maxClassesPerTeacher) : undefined,
			teacherCapacityPolicy: (teacherCapacityPolicy ||
				undefined) as SchoolProfile['teacherCapacityPolicy'],
			maxClassSize: maxClassSize ? Number(maxClassSize) : undefined,
			coursesPerStudent: coursesPerStudent ? Number(coursesPerStudent) : undefined,
			classSizePolicy: classSizePolicy as SchoolProfile['classSizePolicy'],
			counts: {
				...school.counts,
				classesPerSchool: Number(target),
				coursesPerSchool: courses.length
			},
			courseDetails: courses.map((course) => ({
				scedCode: course.scedCode,
				allowGradeMismatch: course.scedCode ? true : undefined,
				title: course.title,
				terms: course.terms.length ? course.terms : undefined,
				subjects: course.subjects ? parseCourseSubjects(course.subjects) : undefined,
				sections: course.sections === '' ? undefined : Number(course.sections)
			}))
		};
		return previewClasses(schools, data.seed, data.calendar, data.classTerms)?.[data.schoolIndex];
	});
	const catalog = listScedCourses();
	let eligible = $derived(new Set(listScedCourses(school.grades).map((c) => c.code)));
	let search = $state('');
	let courseToAdd = $state('');
	function filterCatalog(query: string) {
		const term = query.trim().toLowerCase();
		return catalog.filter((c) =>
			[c.code, c.title, c.subject].join(' ').toLowerCase().includes(term)
		);
	}
	let matches = $derived(filterCatalog(search));
	let picker = $state<HTMLDialogElement>();
	let rowIndex = $state(0);
	let rowQuery = $state('');
	let results = $derived(filterCatalog(rowQuery));
	let limit = $state(40);

	function openPicker(index: number) {
		rowIndex = index;
		rowQuery = '';
		limit = 40;
		picker?.showModal();
		picker?.querySelector('input')?.focus();
	}

	function chooseCourse(definition?: (typeof catalog)[number]) {
		const subjects = definition ? [definition.subject] : [];
		courses = courses.map((course, index) =>
			index === rowIndex
				? {
						...course,
						custom: false,
						scedCode: definition?.code,
						title: definition?.title ?? '',
						subjects: subjects.join(', '),
						existingSubjects: subjects
					}
				: course
		);
		picker?.close();
	}

	function addCourse() {
		const definition = catalog.find((c) => c.code === courseToAdd);
		const selectedCourse = definition
			? { title: definition.title, subjects: [definition.subject] }
			: data.catalogCourses.find((c) => c.id === courseToAdd);
		courses = [
			...courses,
			{
				key: Symbol(),
				custom: courseToAdd === 'custom',
				scedCode: definition?.code,
				title: selectedCourse?.title ?? '',
				subjects: selectedCourse?.subjects.join(', ') ?? '',
				existingSubjects: selectedCourse?.subjects ?? [],
				sections: '',
				terms: []
			}
		];
		courseToAdd = '';
		search = '';
	}
</script>

<svelte:head>
	<title>{data.schoolName} | OneRoster</title>
</svelte:head>

<a
	href={districtUrl}
	class="inline-flex items-center gap-2 text-sm font-semibold text-teal-800 hover:underline"
>
	<span aria-hidden="true">←</span> District settings
</a>
<h1 class="mt-4 text-3xl font-bold tracking-tight text-slate-950 sm:text-4xl">{data.schoolName}</h1>
<p class="mt-1 text-slate-600">{data.districtName}</p>

{#if school.setup?.mode === 'course'}
	{#key school.id}
		<CourseList
			templates={data.templates}
			district={data.district}
			index={data.schoolIndex}
			locked={data.hasBaseline}
			error={form?.error}
		/>
	{/key}
{:else}
	<form method="POST" action="?/save" use:enhance class="mt-7 max-w-4xl">
		{#if form?.error}
			<p
				role="alert"
				class="mb-4 rounded-lg border border-red-200 bg-red-50 p-4 text-sm font-medium text-red-900"
			>
				{form.error}
			</p>
		{/if}
		<section
			aria-labelledby="course-plan"
			class="rounded-xl border border-slate-200 bg-white p-5 sm:p-6"
		>
			<h2 id="course-plan" class="text-lg font-semibold tracking-tight">Course plan</h2>
			{#if data.hasBaseline}
				<p class="mt-1 text-sm text-slate-600">
					Course setup is read-only after baseline generation.
				</p>
			{/if}
			<div class="mt-4 flex flex-wrap items-end gap-4">
				<label class="block w-40 text-sm font-medium">
					Class target
					<input
						class="form-input"
						name="target"
						type="number"
						min="0"
						step="1"
						required
						value={target}
						oninput={(event) => (target = event.currentTarget.value)}
						readonly={data.hasBaseline}
					/>
				</label>
				<label class="block w-44 text-sm font-medium">
					Courses per student
					<input
						class="form-input"
						type="number"
						id="coursesPerStudent"
						name="coursesPerStudent"
						min="0"
						step="1"
						placeholder="All eligible"
						value={coursesPerStudent}
						readonly={data.hasBaseline}
						oninput={(event) => (coursesPerStudent = event.currentTarget.value)}
					/>
				</label>
				<label class="block w-44 text-sm font-medium">
					Maximum class size
					<input
						class="form-input"
						type="number"
						id="maxClassSize"
						name="maxClassSize"
						min="1"
						step="1"
						placeholder="Unlimited"
						value={maxClassSize}
						readonly={data.hasBaseline}
						oninput={(event) => (maxClassSize = event.currentTarget.value)}
					/>
				</label>
				<label class="block text-sm font-medium">
					When classes fill up
					<select
						class="form-input"
						name="classSizePolicy"
						bind:value={classSizePolicy}
						disabled={data.hasBaseline}
					>
						<option value="error">Stop and report</option>
						<option value="overfill">Allow larger classes</option>
						<option value="add-sections">Add sections</option>
						<option value="skip">Skip excess enrollments</option>
					</select>
				</label>
				<output class="mb-2 text-sm font-semibold">
					{preview
						? preview.counts.classes + ' classes planned'
						: 'Check the course plan and enrollment limits.'}
				</output>
			</div>
			<p class="mt-2 text-sm text-slate-600">
				Students take one section per selected course. Only students count toward the maximum. Leave
				both limits blank for all eligible courses with unlimited seats.
			</p>
			<div class="mt-4 grid items-end gap-4 sm:grid-cols-3">
				<label class="block text-sm font-medium">
					Maximum classes per teacher
					<input
						class="form-input"
						type="number"
						min="1"
						id="maxClassesPerTeacher"
						name="maxClassesPerTeacher"
						value={maxClassesPerTeacher}
						readonly={data.hasBaseline}
						oninput={(event) => (maxClassesPerTeacher = event.currentTarget.value)}
					/>
				</label>
				<label class="block text-sm font-medium">
					When teachers reach capacity
					<select
						class="form-input"
						id="teacherCapacityPolicy"
						name="teacherCapacityPolicy"
						bind:value={teacherCapacityPolicy}
						disabled={data.hasBaseline}
					>
						<option value="">Automatic</option>
						<option value="error">Stop and report</option>
						<option value="overload">Allow extra classes</option>
						<option value="add-teachers">Add teachers</option>
						<option value="skip">Leave classes unstaffed</option>
					</select>
				</label>
				<output class="mb-2 text-sm font-semibold">
					{preview
						? preview.counts.teachers +
							(preview.counts.teachers === 1 ? ' teacher planned' : ' teachers planned')
						: 'Check the course plan and staffing limits.'}
				</output>
			</div>
			<p class="mt-2 text-sm text-slate-600">
				Leave the maximum blank for unlimited classes. Automatic stops if a set limit is exceeded.
				Without a limit, schools with zero teachers can have unstaffed classes.
			</p>
			<div class="mt-4 grid items-end gap-4 sm:grid-cols-2">
				<label class="block text-sm font-medium">
					Periods per day
					<input
						class="form-input"
						type="number"
						id="periodsPerDay"
						name="periodsPerDay"
						min="1"
						placeholder="8"
						value={periodsPerDay}
						readonly={data.hasBaseline}
						oninput={(event) => (periodsPerDay = event.currentTarget.value)}
					/>
				</label>
				<label class="block text-sm font-medium">
					When student schedules conflict
					<select
						class="form-input"
						id="scheduleConflictPolicy"
						name="scheduleConflictPolicy"
						bind:value={scheduleConflictPolicy}
						disabled={data.hasBaseline}
					>
						<option value="add-periods">Add periods</option>
						<option value="add-sections">Add sections</option>
						<option value="skip">Skip conflicting enrollments</option>
						<option value="allow-conflicts">Allow student conflicts</option>
						<option value="error">Stop and report</option>
					</select>
				</label>
			</div>
			<p class="mt-2 text-sm text-slate-600">
				The generator tries other sections first. Only Add periods can extend the day. Teachers
				always need a free period during overlapping terms.
			</p>
			{#if data.terms.length > 1}
				<p class="mt-3 text-sm text-slate-600">
					Leave terms unchecked to use the district selection.
				</p>
			{/if}
			{#if courses.length > 0}
				<p class="mt-3 text-sm text-slate-600">
					Blank titles use the SCED courses shown for this school’s grades. Blank class counts use
					the values shown.
				</p>
				<p class="mt-1 text-sm text-slate-600">
					Type a title to override the default, or choose a SCED course for that row. Editing a
					selected title or subject makes it a custom course.
				</p>
			{:else}
				<p class="mt-3 text-sm text-slate-600">No courses in this plan.</p>
			{/if}
			{#each courses as course, index (course.key)}
				{@const planned = preview?.courses[index]}
				<input type="hidden" name="scedCode" value={course.scedCode ?? ''} />
				<div class="mt-3 flex flex-wrap items-start gap-3">
					<div class="min-w-40 flex-1 basis-full text-sm font-medium sm:basis-0">
						<label class="block">
							Course title {index + 1}
							<input
								class="form-input"
								id={'title-' + index}
								name="title"
								required={course.custom}
								pattern={course.custom ? '.*\\S.*' : undefined}
								placeholder={course.custom ? 'Enter a custom title' : planned?.title}
								value={course.title}
								oninput={(event) => {
									const title = event.currentTarget.value;
									courses = courses.map((row) =>
										row.key === course.key ? { ...row, title, scedCode: undefined } : row
									);
								}}
								readonly={data.hasBaseline}
							/>
						</label>
						<div class="mt-1 flex flex-wrap items-center justify-between gap-x-2 text-xs">
							{#if !course.custom && planned?.scedCode}<span class="text-slate-600">
									SCED {planned.scedCode}{eligible.has(planned.scedCode)
										? ''
										: ' · All school grades (override)'}
								</span>{/if}
							{#if !data.hasBaseline}
								<button
									type="button"
									aria-haspopup="dialog"
									aria-label="Choose SCED for course {index + 1}"
									class="py-1 font-semibold text-teal-800 hover:underline"
									onclick={() => openPicker(index)}
								>
									Choose SCED <span aria-hidden="true">▾</span>
								</button>
							{/if}
						</div>
					</div>
					<div class="min-w-32 flex-1 basis-full sm:basis-0">
						<SubjectPicker
							label="Subjects for course {index + 1}"
							placeholder={course.custom && !course.title
								? undefined
								: planned?.subjects.join(', ')}
							value={course.subjects}
							existingSubjects={course.existingSubjects}
							readOnly={data.hasBaseline}
							onChange={(subjects: string) => {
								courses = courses.map((row) =>
									row.key === course.key ? { ...row, subjects, scedCode: undefined } : row
								);
							}}
						/>
					</div>
					<label class="block w-32 text-sm font-medium">
						<span aria-hidden="true">Classes</span>
						<input
							aria-label="Classes for course {index + 1}"
							class="form-input tabular-nums"
							type="number"
							id={'sections-' + index}
							name="sections"
							value={course.sections}
							min="0"
							max={Number.MAX_SAFE_INTEGER}
							step="1"
							placeholder={String(preview?.courses[index]?.sections ?? '')}
							oninput={(event) => {
								const sections = event.currentTarget.value;
								courses = courses.map((row) => (row === course ? { ...row, sections } : row));
							}}
							readonly={data.hasBaseline}
						/>
					</label>
					{#if data.terms.length > 1}
						<fieldset class="text-sm">
							<legend class="font-medium">Terms</legend>
							{#each data.terms as term (term)}
								<label class="mt-1 block">
									<input
										type="checkbox"
										name={'terms.' + index}
										value={term}
										aria-label={term + ' for course ' + (index + 1)}
										checked={course.terms.includes(term)}
										disabled={data.hasBaseline}
										onchange={(event) => {
											course.terms = event.currentTarget.checked
												? [...course.terms, term]
												: course.terms.filter((t) => t !== term);
										}}
									/>
									{term}
								</label>
							{/each}
						</fieldset>
					{/if}
					{#if !data.hasBaseline}
						<button
							type="button"
							aria-label="Remove course {index + 1}"
							class="mt-6 min-h-9 rounded px-2 text-sm font-medium text-slate-600 hover:bg-slate-50 hover:text-red-800"
							onclick={() => (courses = courses.filter((item) => item !== course))}
						>
							Remove
						</button>
					{/if}
				</div>
			{/each}
			{#if !data.hasBaseline}
				<div class="mt-5 flex flex-wrap items-end gap-3 border-t border-slate-200 pt-4">
					<label class="min-w-44 flex-1 text-sm font-medium">
						Search SCED
						<input
							class="form-input"
							type="search"
							placeholder="Code, title or subject"
							value={search}
							oninput={(event) => {
								search = event.currentTarget.value;
								courseToAdd = search.trim() ? (matches[0]?.code ?? '') : '';
							}}
						/>
					</label>
					<label class="min-w-0 basis-full text-sm font-medium sm:flex-[2]">
						Course to add
						<select class="form-input" bind:value={courseToAdd}>
							<option value="">
								{search.trim() && !matches.length
									? 'No matching SCED courses'
									: 'Automatic SCED course'}
							</option>
							<optgroup label="SCED courses ({matches.length})">
								{#each matches as course (course.code)}
									<option value={course.code}>
										{course.code} · {course.title} · {course.subject}{eligible.has(course.code)
											? ''
											: ' · Outside school grades'}
									</option>
								{/each}
							</optgroup>
							{#if data.catalogCourses.length}
								<optgroup label="Saved courses">
									{#each data.catalogCourses as course (course.id)}
										<option value={course.id}>
											{course.title}{course.subjects.length
												? ' · ' + course.subjects.join(', ')
												: ''}
										</option>
									{/each}
								</optgroup>
							{/if}
							<option value="custom">Custom course</option>
						</select>
					</label>
					<button
						type="button"
						class="secondary-button disabled:opacity-50"
						disabled={Boolean(search.trim() && !matches.length && !courseToAdd)}
						onclick={addCourse}
					>
						<span aria-hidden="true">+</span> Add course
					</button>
				</div>
			{/if}
		</section>

		{#if !data.hasBaseline}
			<div class="mt-5 flex flex-wrap items-center gap-3">
				<button class="primary-button">Save course plan</button>
				<a href={districtUrl} class="secondary-button">Cancel</a>
			</div>
		{/if}
	</form>

	{#if !data.hasBaseline}
		<dialog
			bind:this={picker}
			aria-labelledby="picker-title"
			class="m-auto w-[calc(100%-2rem)] max-w-lg rounded-xl bg-white p-5 text-slate-900 shadow-xl backdrop:bg-slate-950/40"
		>
			<div class="flex items-center justify-between gap-2">
				<h2 id="picker-title" class="text-lg font-semibold">
					Choose SCED for course {rowIndex + 1}
				</h2>
				<button
					type="button"
					class="text-sm font-medium text-slate-600 hover:underline"
					onclick={() => picker?.close()}
				>
					Cancel
				</button>
			</div>
			<label class="mt-4 block text-sm font-medium">
				Search by code, title or subject
				<input
					class="form-input"
					type="search"
					bind:value={rowQuery}
					oninput={() => (limit = 40)}
					placeholder="Algebra I or 02052"
				/>
			</label>
			<p class="my-3 text-xs text-slate-600" role="status">
				{results.length} matching {results.length === 1 ? 'course' : 'courses'} in the full SCED catalog
			</p>
			{#key rowQuery}
				<div
					class="max-h-[45vh] divide-y divide-slate-200 overflow-y-auto rounded-lg border border-slate-200"
				>
					{#each results.slice(0, limit) as item (item.code)}
						<button
							type="button"
							class="block w-full px-3 py-2 text-left text-sm hover:bg-teal-50 focus-visible:outline-offset-[-2px]"
							onclick={() => chooseCourse(item)}
						>
							<span class="font-semibold">{item.title}</span>
							<span class="block text-xs text-slate-600">SCED {item.code} · {item.subject}</span>
							{#if !eligible.has(item.code)}<span class="block text-xs text-amber-800">
									Outside school grades · Applies to all grades at this school
								</span>{/if}
						</button>
					{:else}<p class="p-3 text-sm">
							Try another search or cancel to enter a custom title.
						</p>{/each}
					{#if results.length > limit}<button
							type="button"
							class="w-full p-3 text-sm font-semibold text-teal-800"
							onclick={() => (limit += 40)}
						>
							Show more courses
						</button>{/if}
				</div>
			{/key}
			<button type="button" class="secondary-button mt-4" onclick={() => chooseCourse()}>
				Use automatic title and subject
			</button>
		</dialog>
	{/if}
{/if}
