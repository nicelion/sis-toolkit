import { activeEnrollment, classTerms } from '@nicelion/oneroster-generator';
import { bulkFiles, type Roster } from '#lib/roster.js';

export function assignments(roster: Roster, asOf: string) {
	const terms = classTerms(bulkFiles(roster));
	const users = new Map(roster.users.map((r) => [r.sourcedId, r]));
	const sections = new Map(roster.classes.map((r) => [r.sourcedId, r]));
	const schools = new Map(roster.orgs.map((r) => [r.sourcedId, r.name]));
	const courses = new Map(roster.courses.map((r) => [r.sourcedId, r.title]));
	return roster.enrollments.map((row) => {
		const user = users.get(row.userSourcedId);
		const section = sections.get(row.classSourcedId);
		const upcoming = terms
			.get(row.classSourcedId)
			?.some(
				(term) =>
					term.endDate > asOf &&
					(!row.endDate || (row.endDate > asOf && row.endDate > term.beginDate)) &&
					(!row.beginDate || row.beginDate < term.endDate)
			);
		const status = activeEnrollment(row, asOf, terms) ? 'Current' : upcoming ? 'Upcoming' : 'Ended';
		return {
			row,
			status,
			name: user ? user.givenName + ' ' + user.familyName : row.userSourcedId,
			email: user?.email ?? '',
			grade: user?.grades.join(', ') ?? '',
			section: section?.title ?? row.classSourcedId,
			courseId: section?.courseSourcedId ?? '',
			course: courses.get(section?.courseSourcedId ?? '') ?? '',
			school: schools.get(row.schoolSourcedId) ?? row.schoolSourcedId
		};
	});
}
export type Assignment = ReturnType<typeof assignments>[number];
export function enrollmentRows(items: Assignment[]) {
	return items.map(({ row, name, section, status, course, courseId, school, email }) => ({
		id: row.sourcedId,
		schools: [row.schoolSourcedId],
		links: {
			Person: {
				directory: row.role === 'student' ? 'students' : 'staff',
				record: row.userSourcedId
			},
			Section: { directory: 'sections', record: row.classSourcedId }
		},
		search: [name, email, row.userSourcedId, section, row.classSourcedId, course, courseId],
		values: {
			Role: row.role,
			Person: name,
			Section: section,
			Course: course,
			School: school,
			Status: status,
			Start: row.beginDate ?? '',
			End: row.endDate ?? '',
			sourcedId: row.sourcedId
		}
	}));
}
