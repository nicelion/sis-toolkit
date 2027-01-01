import { scheduleConflicts } from './conflicts';
import { peopleConditions, type Condition } from './conditions';
import { districtSchedule } from './schedule';
import { assignments, enrollmentRows } from './enrollments';
import { adultRows, familyConnections, schoolMemberships } from './adults';
import { browseOfferings } from './offerings';
import { activeOn, classTerms, type Snapshot } from '@nicelion/oneroster-generator';
import { staffRows, staffProfile } from './staff';
import { browseDirectory, countRows } from './directory';
import { isCalendarDate } from '#lib/calendar-date.js';
import { bulkFiles, type Roster } from '#lib/roster.js';

export function browseRoster(
	roster: Roster,
	query: URLSearchParams,
	effectiveDate?: string,
	snapshot?: Snapshot,
	pagination: 'page' | 'all' = 'page'
) {
	const schools = roster.orgs.filter((row) => row.type === 'school');
	const school = schools.find((row) => row.sourcedId === query.get('scope'));
	const firstTerm = roster.academicSessions
		.filter((row) => row.type === 'term')
		.map((row) => row.startDate)
		.sort()[0];
	const requested = query.get('asOf');
	const asOf = requested && isCalendarDate(requested) ? requested : (effectiveDate ?? firstTerm);
	const terms = classTerms(bulkFiles(roster));
	const items = assignments(roster, asOf, terms);
	const visible = items.filter(
		(item) => item.status === 'Current' || query.has(item.status.toLowerCase())
	);
	const { termLabels, courseRows, sectionRows, sectionConditions, course, section } =
		browseOfferings(roster, query, visible, asOf, terms, school?.sourcedId, snapshot);
	const students = studentRows(roster, schools, asOf);
	const conflicts = scheduleConflicts(roster, items, school?.sourcedId);
	const conditions: Condition[] = [
		...peopleConditions(roster, asOf, students, items, snapshot?.families ?? [], school?.sourcedId),
		...sectionConditions,
		...conflicts.conditions
	];
	const directories = [
		{ key: 'students', label: 'Students', rows: students },
		{ key: 'adults', label: 'Parents & Guardians', rows: adultRows(roster, schools, asOf) },
		{ key: 'courses', label: 'Courses', rows: courseRows },
		{ key: 'sections', label: 'Sections', rows: sectionRows },
		{ key: 'staff', label: 'Staff', rows: staffRows(roster, asOf) },
		{ key: 'enrollments', label: 'Enrollments', rows: enrollmentRows(visible) }
	];
	const counts = directories.map(({ key, label, rows }) => countRows(key, label, rows));
	const key = query.get('directory');
	const selected = directories.find((item) => item.key === key);
	const directory =
		selected &&
		browseDirectory(
			selected.rows,
			query,
			school?.sourcedId,
			pagination,
			conditions.filter((item) => item.directory === key),
			termLabels
		);
	const student =
		key === 'students' && query.has('record')
			? studentProfile(roster, query.get('record')!, schools, asOf)
			: undefined;
	const connections =
		(student || key === 'adults') && query.has('record')
			? familyConnections(
					roster,
					snapshot?.families ?? [],
					query.get('record')!,
					key === 'adults',
					asOf,
					school?.sourcedId
				)
			: undefined;
	const staff =
		key === 'staff' && query.has('record')
			? staffProfile(roster, query.get('record')!, asOf, school?.sourcedId)
			: undefined;
	const enrollment =
		key === 'enrollments'
			? items.find((item) => item.row.sourcedId === query.get('record'))
			: undefined;
	function rawRecords() {
		if (course) return [{ file: 'courses.csv', row: course.row }];
		if (section) return [{ file: 'classes.csv', row: section.row }];
		if (enrollment) return [{ file: 'enrollments.csv', row: enrollment.row }];
		if (!selected && school) return [{ file: 'orgs.csv', row: school }];
		if (!(student || staff || connections)) return;
		const id = query.get('record');
		// Prefer the original row because rosterRows normalizes omitted arrays.
		const users = snapshot?.roster.files['users.csv']?.rows ?? roster.users;
		const user = users.find((row) => row.sourcedId === id);
		if (user)
			return [
				{ file: 'users.csv', row: user },
				...roster.roles
					.filter((row) => row.userSourcedId === id)
					.map((row) => ({ file: 'roles.csv', row }))
			];
	}
	return {
		raw: rawRecords(),
		indicators: conditions.map(({ ids, ...condition }) => ({ ...condition, total: ids.size })),
		schedule:
			student || staff
				? districtSchedule(roster, items, query.get('record')!, conflicts.enrollmentIds)
				: undefined,
		enrollment,
		schools,
		school,
		asOf,
		counts,
		directory,
		student,
		connections,
		staff,
		course,
		section
	};
}

function studentProfile(roster: Roster, id: string, schools: Roster['orgs'], asOf: string) {
	const user = roster.users.find((row) => row.sourcedId === id);
	const roles = roster.roles
		.filter((role) => role.role === 'student' && role.userSourcedId === id)
		.map((role) => ({
			...role,
			school: schools.find((s) => s.sourcedId === role.orgSourcedId)?.name ?? role.orgSourcedId,
			current: activeOn(role, asOf)
		}));
	if (user && roles.length)
		return {
			user: {
				sourcedId: id,
				name: user.givenName + ' ' + user.familyName,
				email: user.email,
				username: user.username,
				grades: user.grades
			},
			roles
		};
}

function studentRows(roster: Roster, schools: Roster['orgs'], asOf: string) {
	const names = new Map(schools.map((row) => [row.sourcedId, row.name]));
	const memberships = schoolMemberships(roster, names, asOf, (role) => role === 'student');
	return roster.users
		.filter((user) => memberships.get(user.sourcedId)?.size)
		.map((user) => {
			const ids = [...memberships.get(user.sourcedId)!];
			return {
				id: user.sourcedId,
				schools: ids,
				filters: { grade: user.grades },
				search: [user.givenName + ' ' + user.familyName, user.email ?? ''],
				values: {
					Name: user.givenName + ' ' + user.familyName,
					Grade: user.grades.join(', '),
					Schools: ids.map((id) => names.get(id)).join(', '),
					Email: user.email ?? '',
					sourcedId: user.sourcedId
				}
			};
		});
}
