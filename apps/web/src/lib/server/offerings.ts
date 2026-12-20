import type { Snapshot } from '@nicelion/oneroster-generator';
import type { Roster } from '#lib/roster.js';

export function browseOfferings(roster: Roster, query: URLSearchParams, snapshot?: Snapshot) {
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
				term: [...new Set(sections.flatMap((section) => section.termSourcedIds.map(termName)))]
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
	const sectionRows = roster.classes.map((row) => {
		const term = row.termSourcedIds.map(termName);
		return {
			id: row.sourcedId,
			schools: [row.schoolSourcedId],
			filters: { grade: row.grades ?? [], term },
			values: {
				Section: row.title,
				Course: courses.get(row.courseSourcedId) ?? row.courseSourcedId,
				School: schools.get(row.schoolSourcedId) ?? row.schoolSourcedId,
				Grades: row.grades?.join(', ') ?? '',
				Terms: term.join(', '),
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
		courseRows,
		sectionRows,
		section: section && {
			row: section,
			school: schools.get(section.schoolSourcedId),
			course: courses.get(section.courseSourcedId),
			terms: section.termSourcedIds.map(termName),
			capacity: snapshot?.settings.schools.find((row) => row.sourcedId === section.schoolSourcedId)
				?.maxClassSize
		},
		course: course && {
			row: course,
			school: schools.get(course.orgSourcedId),
			sections: byCourse.get(course.sourcedId) ?? []
		}
	};
}
