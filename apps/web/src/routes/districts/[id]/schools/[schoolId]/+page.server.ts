import { library } from '#lib/server/template-library.js';
import { parseTemplate, applyTemplate } from '#lib/school-template.js';
import { resolveConfig } from '@nicelion/oneroster-generator';
import { districtConfig } from '#lib/server/district-roster.js';
import { error, fail, redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import {
	parseCourseSubjects,
	planningFields,
	type PlanningDraft,
	type CourseDetails,
	type CourseCatalog,
	type OfferingPlan,
	type SchoolProfile
} from '#lib/district-profile.js';
import { listCatalogCourses } from '#lib/server/course-catalog.js';
import { getDistrictProfile, updateDistrictProfile } from '#lib/server/district-profiles.js';
import { getBaselineCounts } from '#lib/server/roster-exports.js';
import type { Actions, PageServerLoad } from './$types';

function readSchool(id: string, schoolId: string) {
	const district = getDistrictProfile(id);
	if (!district) error(404, 'District profile not found.');
	const school = district.schools.find((school) => school.id === schoolId);
	if (!school) error(404, 'School profile not found.');
	return { district, school };
}

export const load: PageServerLoad = ({ params }) => {
	const { district, school } = readSchool(params.id, params.schoolId);
	const hasBaseline = Boolean(getBaselineCounts(params.id));
	return {
		district,
		districtId: params.id,
		templates: hasBaseline ? [] : library(),
		districtName: district.name,
		schoolName: school.name,
		calendar: district.calendar,
		classTerms: district.classTerms,
		terms: district.calendar.terms.map((term) => term.title),
		courseDetails: Array.from({ length: school.counts.coursesPerSchool }, (_, index) => {
			const course = school.courseDetails?.[index];
			return {
				scedCode: course?.scedCode,
				title: course?.title ?? '',
				subjects: course?.subjects?.join(', ') ?? '',
				sections: String(course?.sections ?? ''),
				terms: course?.terms ?? []
			};
		}),
		seed: district.seed,
		schools: district.schools,
		schoolIndex: district.schools.indexOf(school),
		defaultClassCount: school.counts.classesPerSchool,
		hasBaseline,
		catalogCourses: hasBaseline ? [] : listCatalogCourses()
	};
};

export const actions: Actions = {
	template: async ({ params, request }) => {
		const fields = await request.formData();
		const { district, school } = readSchool(params.id, params.schoolId);
		if (getBaselineCounts(params.id) || school.setup?.mode !== 'course')
			return fail(409, { values: undefined, error: 'This school is no longer editable.' });
		try {
			const json = fields.get('template');
			const title = fields.get('name');
			if (typeof json !== 'string') throw Error('Missing template.');
			const template = parseTemplate(json);
			const name = typeof title === 'string' ? title.trim() : '';
			if (name) {
				applyTemplate(district, template, [params.schoolId]);
				library({ name, template });
				return { values: undefined, error: undefined };
			}
			const percent = Number(fields.get('percent'));
			const { profile } = applyTemplate(
				district,
				template,
				fields.getAll('targets').map(String),
				percent ? { seed: Number(fields.get('seed')), percent } : undefined
			);
			if (!updateDistrictProfile(params.id, profile)) throw Error('District no longer exists.');
		} catch (e) {
			return fail(400, { values: undefined, error: (e as Error).message });
		}
		redirect(303, resolve('/districts/[id]?settings', { id: params.id }));
	},
	offerings: async ({ params, request }) => {
		const { district, school } = readSchool(params.id, params.schoolId);
		if (getBaselineCounts(params.id) || school.setup?.mode !== 'course')
			return fail(409, { values: undefined, error: 'This course list is no longer editable.' });
		const fields = await request.formData();
		try {
			const plan = fields.get('plan');
			const catalog = fields.get('catalog');
			if (typeof plan !== 'string' || typeof catalog !== 'string') throw Error();
			// Select only offering fields. The generator validates their contents before persistence.
			const { courses, populationSources, enrollmentRequirements } = JSON.parse(
				plan
			) as OfferingPlan;
			if (![courses, populationSources, enrollmentRequirements].every(Array.isArray)) throw Error();
			school.offerings = { courses, populationSources, enrollmentRequirements };
			const nextCourseId = Number(fields.get('nextCourseId'));
			if (!Number.isSafeInteger(nextCourseId) || nextCourseId < 0) throw Error();
			school.nextCourseId = Math.max(school.nextCourseId ?? 0, nextCourseId);
			const planning = fields.get('planning');
			if (typeof planning !== 'string') throw Error();
			const draft = JSON.parse(planning) as PlanningDraft;
			if (
				draft.school.staffing === 'explicit' &&
				(!Number.isSafeInteger(draft.teachers) || draft.teachers < 0)
			)
				throw Error();
			school.planning = Object.fromEntries(
				planningFields.filter((k) => k in draft.school).map((k) => [k, draft.school[k]])
			);
			school.overrides = draft.overrides;
			if (school.planning.staffing === 'explicit') school.counts.teachersPerSchool = draft.teachers;
			district.scheduling = draft.scheduling;
			district.sharedTeachers = draft.sharedTeachers;
			district.visitingStudents = draft.visitingStudents;
			district.strictWarnings = draft.strictWarnings;
			district.courseCatalog = JSON.parse(catalog) as CourseCatalog;
		} catch {
			return fail(400, { values: undefined, error: 'Invalid course list.' });
		}
		const preview = resolveConfig(districtConfig(district));
		if (!preview.valid)
			return fail(400, {
				values: undefined,
				error: preview.diagnostics.map((d) => d.message).join(' ')
			});
		if (!updateDistrictProfile(params.id, district)) error(404, 'District profile not found.');
		redirect(303, resolve('/districts/[id]?settings', { id: params.id }));
	},
	save: async ({ params, request }) => {
		const formData = await request.formData();
		const { district, school } = readSchool(params.id, params.schoolId);
		if (getBaselineCounts(params.id)) {
			return fail(409, { values: undefined, error: 'The baseline has already been generated.' });
		}

		const text = (value: FormDataEntryValue | undefined) =>
			typeof value === 'string' ? value.trim() : '';
		const codes = formData.getAll('scedCode');
		const subjects = formData.getAll('subjects');
		const sections = formData.getAll('sections');
		const courseDetails = formData.getAll('title').map((title, index) => ({
			scedCode: text(codes[index]) || undefined,
			title: text(title),
			subjects: text(subjects[index]),
			sections: text(sections[index]),
			terms: formData.getAll('terms.' + index).map(text)
		}));
		const target = text(formData.get('target') ?? undefined);
		const maxClassSize = text(formData.get('maxClassSize') ?? undefined);
		const coursesPerStudent = text(formData.get('coursesPerStudent') ?? undefined);
		const classSizePolicy = text(formData.get('classSizePolicy') ?? undefined) || 'error';
		const periodsPerDay = text(formData.get('periodsPerDay') ?? undefined);
		const scheduleConflictPolicy = text(formData.get('scheduleConflictPolicy') ?? undefined);
		school.periodsPerDay = periodsPerDay ? Number(periodsPerDay) : undefined;
		school.scheduleConflictPolicy = (scheduleConflictPolicy ||
			undefined) as SchoolProfile['scheduleConflictPolicy'];
		const maxClassesPerTeacher = text(formData.get('maxClassesPerTeacher') ?? undefined);
		const teacherCapacityPolicy = text(formData.get('teacherCapacityPolicy') ?? undefined);
		school.maxClassesPerTeacher = maxClassesPerTeacher ? Number(maxClassesPerTeacher) : undefined;
		school.teacherCapacityPolicy = (teacherCapacityPolicy ||
			undefined) as SchoolProfile['teacherCapacityPolicy'];
		const values = {
			courseDetails,
			target,
			periodsPerDay,
			scheduleConflictPolicy,
			maxClassesPerTeacher,
			teacherCapacityPolicy,
			maxClassSize,
			coursesPerStudent,
			classSizePolicy
		};
		school.maxClassSize = maxClassSize ? Number(maxClassSize) : undefined;
		school.coursesPerStudent = coursesPerStudent ? Number(coursesPerStudent) : undefined;
		school.classSizePolicy = classSizePolicy as SchoolProfile['classSizePolicy'];
		if (!/^\d+$/.test(target))
			return fail(400, { values, error: 'Enter a nonnegative whole number for the class target.' });
		const courses: CourseDetails[] = [];
		for (const [index, { title, subjects, sections, terms, scedCode }] of courseDetails.entries()) {
			const count = sections === '' ? undefined : Number(sections);
			if (count !== undefined && (!/^\d+$/.test(sections) || !Number.isSafeInteger(count))) {
				return fail(400, {
					values,
					error: `Enter a nonnegative whole number of classes for course ${index + 1}.`
				});
			}
			const subjectNames = parseCourseSubjects(subjects);
			courses.push({
				scedCode,
				allowGradeMismatch: scedCode ? true : undefined,
				title,
				subjects: subjectNames.length ? subjectNames : undefined,
				terms: terms.length ? terms : undefined,
				sections: count
			});
		}

		school.counts.coursesPerSchool = courses.length;
		school.counts.classesPerSchool = Number(target);
		school.courseDetails = courses;
		const preview = resolveConfig(districtConfig(district));
		if (!preview.valid)
			return fail(400, { values, error: preview.diagnostics.map((d) => d.message).join(' ') });
		if (!updateDistrictProfile(params.id, district)) error(404, 'District profile not found.');
		redirect(303, resolve('/districts/[id]?settings', { id: params.id }));
	}
};
