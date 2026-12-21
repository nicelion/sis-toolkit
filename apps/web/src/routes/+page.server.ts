import { fail, redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { parseCourseSubjects } from '#lib/district-profile.js';
import {
	addCatalogCourse,
	deleteCatalogCourse,
	listCatalogCourses,
	updateCatalogCourse
} from '#lib/server/course-catalog.js';
import { listDistrictProfiles } from '#lib/server/district-profiles.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = () => ({
	districts: listDistrictProfiles(),
	catalogCourses: listCatalogCourses()
});

export const actions: Actions = {
	saveCourse: async ({ request }) => {
		const formData = await request.formData();
		const courseId = formData.get('courseId');
		const rawTitle = formData.get('title');
		const rawSubjects = formData.get('subjects');
		const title = typeof rawTitle === 'string' ? rawTitle.trim() : '';
		if (!title) return fail(400, { error: 'Enter a course title.' });
		const subjects = parseCourseSubjects(typeof rawSubjects === 'string' ? rawSubjects : '');

		if (
			courseId !== null &&
			(typeof courseId !== 'string' || !updateCatalogCourse(courseId, title, subjects))
		) {
			return fail(404, { error: 'Saved course not found.' });
		}
		const id = courseId ?? addCatalogCourse(title, subjects);
		redirect(303, `${resolve('/')}#course-${id}`);
	},
	deleteCourse: async ({ request }) => {
		const courseId = (await request.formData()).get('courseId');
		if (typeof courseId !== 'string' || !deleteCatalogCourse(courseId)) {
			return fail(404, { error: 'Saved course not found.' });
		}
		redirect(303, `${resolve('/')}#saved-courses`);
	}
};
