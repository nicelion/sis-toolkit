<script lang="ts">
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
				title: course.title,
				terms: course.terms.length ? course.terms : undefined,
				subjects: course.subjects ? parseCourseSubjects(course.subjects) : undefined,
				sections: course.sections === '' ? undefined : Number(course.sections)
			}))
		};
		return previewClasses(schools, data.seed, data.calendar, data.classTerms)?.[data.schoolIndex];
	});
	let courseGroups = $derived([
		{ label: 'Predefined courses', courses: data.predefinedCourses },
		{ label: 'Saved courses', courses: data.catalogCourses }
	]);
	let courseToAdd = $state('');

	function addCourse() {
		const selectedCourse = courseGroups
			.flatMap((group) => group.courses)
			.find((course) => course.id === courseToAdd);
		courses = [
			...courses,
			{
				key: Symbol(),
				title: selectedCourse?.title ?? '',
				subjects: selectedCourse?.subjects.join(', ') ?? '',
				existingSubjects: selectedCourse?.subjects ?? [],
				sections: '',
				terms: []
			}
		];
		courseToAdd = '';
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
			The generator tries other sections first. Only Add periods can extend the day. Teachers always
			need a free period during overlapping terms.
		</p>
		{#if data.terms.length > 1}
			<p class="mt-3 text-sm text-slate-600">
				Leave terms unchecked to use the district selection.
			</p>
		{/if}
		{#if courses.length > 0}
			<p class="mt-3 text-sm text-slate-600">
				Blank titles are generated. Blank class counts use the values shown.
			</p>
			<p class="mt-1 text-sm text-slate-600">
				Leave the title and subjects blank to pick a SCED course for this school’s grades. Custom
				titles default to their own subject.
			</p>
		{:else}
			<p class="mt-3 text-sm text-slate-600">No courses in this plan.</p>
		{/if}
		{#each courses as course, index (course.key)}
			<div class="mt-3 flex flex-wrap items-start gap-3">
				<label class="block min-w-40 flex-1 basis-full text-sm font-medium sm:basis-0">
					Course title {index + 1}
					<input
						class="form-input"
						name="title"
						value={course.title}
						oninput={(event) => (course.title = event.currentTarget.value)}
						readonly={data.hasBaseline}
					/>
				</label>
				<div class="min-w-32 flex-1 basis-full sm:basis-0">
					<SubjectPicker
						label="Subjects for course {index + 1}"
						value={course.subjects}
						existingSubjects={course.existingSubjects}
						readOnly={data.hasBaseline}
						onChange={(subjects: string) => {
							courses = courses.map((row) => (row.key === course.key ? { ...row, subjects } : row));
						}}
					/>
				</div>
				<label class="block w-32 text-sm font-medium">
					<span aria-hidden="true">Classes</span>
					<input
						aria-label="Classes for course {index + 1}"
						class="form-input tabular-nums"
						type="number"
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
			<div class="mt-4 flex flex-wrap items-end gap-3">
				<label class="block w-full text-sm font-medium sm:max-w-sm">
					Course to add
					<select class="form-input" bind:value={courseToAdd}>
						<option value="">Custom course</option>
						{#each courseGroups as group (group.label)}
							{#if group.courses.length}
								<optgroup label={group.label}>
									{#each group.courses as course (course.id)}
										<option value={course.id}>
											{course.title}{course.subjects.length
												? ` · ${course.subjects.join(', ')}`
												: ''}
										</option>
									{/each}
								</optgroup>
							{/if}
						{/each}
					</select>
				</label>
				<button type="button" class="secondary-button" onclick={addCourse}>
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
