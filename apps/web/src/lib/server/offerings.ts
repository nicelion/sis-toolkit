import type { Assignment } from './enrollments';
import { type classTerms, classTermEndOn, type Snapshot } from '@nicelion/oneroster-generator';
import { type Roster } from '#lib/roster.js';

export function browseOfferings(
	roster: Roster,
	query: URLSearchParams,
	items: Assignment[],
	asOf: string,
	dates: ReturnType<typeof classTerms>,
	scope?: string,
	snapshot?: Snapshot
) {
	const schools = new Map(roster.orgs.map((row) => [row.sourcedId, row.name]));
	const terms = new Map(roster.academicSessions.map((row) => [row.sourcedId, row.title]));
	const courses = new Map(roster.courses.map((row) => [row.sourcedId, row.title]));
	const byCourse = new Map<string, Roster['classes']>();
	for (const row of roster.classes) {
		const sections = byCourse.get(row.courseSourcedId) ?? [];
		sections.push(row);
		byCourse.set(row.courseSourcedId, sections);
	}
	const termName = (id: string) => terms.get(id) ?? id;
	const courseRows = roster.courses.map((row) => {
		const sections = byCourse.get(row.sourcedId) ?? [];
		return {
			id: row.sourcedId,
			schools: [row.orgSourcedId],
			filters: {
				grade: row.grades ?? [],
				term: [...new Set(sections.flatMap((section) => section.termSourcedIds))]
			},
			values: {
				Course: row.title,
				School: schools.get(row.orgSourcedId) ?? row.orgSourcedId,
				Grades: row.grades?.join(', ') ?? '',
				Sections: String(sections.length),
				sourcedId: row.sourcedId
			}
		};
	});
	const bySection = new Map<string, Assignment[]>();
	for (const item of items) {
		const members = bySection.get(item.row.classSourcedId) ?? [];
		members.push(item);
		bySection.set(item.row.classSourcedId, members);
	}
	const q = query.get('q')?.trim().toLowerCase();
	const personFields = (item: Assignment) => [
		item.name,
		item.email,
		item.row.userSourcedId,
		item.row.sourcedId
	];
	const limits = new Map(
		snapshot?.settings.schools.map((school) => [school.sourcedId, school.maxClassSize])
	);
	const overcapacity = new Set<string>();
	const empty = new Set<string>();
	const unstaffed = new Set<string>();
	const sectionConditions = [
		{ directory: 'sections', key: 'no-students', label: 'No active students', ids: empty },
		{ directory: 'sections', key: 'no-teachers', label: 'No active teachers', ids: unstaffed },
		{ directory: 'sections', key: 'overcapacity', label: 'Overcapacity', ids: overcapacity }
	];
	const sectionRows = roster.classes.map((row) => {
		const members = bySection.get(row.sourcedId) ?? [];
		const students = new Set(
			members
				.filter((item) => item.row.role === 'student' && item.status === 'Current')
				.map((item) => item.row.userSourcedId)
		);
		const teachers = members.filter((item) => item.row.role === 'teacher');
		if ((!scope || scope === row.schoolSourcedId) && classTermEndOn(row.sourcedId, asOf, dates)) {
			const maximum = limits.get(row.schoolSourcedId);
			if (maximum !== undefined && students.size > maximum) overcapacity.add(row.sourcedId);
			if (!students.size) empty.add(row.sourcedId);
			if (!teachers.some((item) => item.status === 'Current')) unstaffed.add(row.sourcedId);
		}
		const term = row.termSourcedIds.map(termName);
		return {
			id: row.sourcedId,
			schools: [row.schoolSourcedId],
			filters: { grade: row.grades ?? [], term: row.termSourcedIds },
			links: { Assignments: { directory: 'enrollments', sectionId: row.sourcedId } },
			search: [
				row.title,
				row.courseSourcedId,
				courses.get(row.courseSourcedId) ?? '',
				...members.flatMap(personFields)
			],
			values: {
				Section: row.title,
				Course: courses.get(row.courseSourcedId) ?? row.courseSourcedId,
				School: schools.get(row.schoolSourcedId) ?? row.schoolSourcedId,
				Grades: row.grades?.join(', ') ?? '',
				Terms: term.join(', '),
				Teachers: teachers
					.map(
						(item) =>
							item.name +
							(item.row.primary ? ' (primary)' : '') +
							(item.status === 'Current' ? '' : ' · ' + item.status)
					)
					.join(', '),
				Occupancy: String(students.size),
				Assignments: String(members.length),
				Periods: row.periods?.join(', ') ?? '',
				sourcedId: row.sourcedId
			}
		};
	});
	const course =
		query.get('directory') === 'courses'
			? roster.courses.find((row) => row.sourcedId === query.get('record'))
			: undefined;
	const section =
		query.get('directory') === 'sections'
			? roster.classes.find((row) => row.sourcedId === query.get('record'))
			: undefined;
	return {
		termLabels: new Map(
			roster.academicSessions.map((row) => [
				row.sourcedId,
				row.title + ' (' + row.startDate + ' – ' + row.endDate + ')'
			])
		),
		courseRows,
		sectionRows,
		sectionConditions,
		section: section && {
			row: section,
			members: (bySection.get(section.sourcedId) ?? []).map((item) => ({
				...item,
				match: !!q && personFields(item).some((field) => field.toLowerCase().includes(q))
			})),
			school: schools.get(section.schoolSourcedId),
			course: courses.get(section.courseSourcedId),
			terms: section.termSourcedIds.map(termName),
			capacity: limits.get(section.schoolSourcedId)
		},
		course: course && {
			row: course,
			school: schools.get(course.orgSourcedId),
			sections: byCourse.get(course.sourcedId) ?? []
		}
	};
}
