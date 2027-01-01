import { activeOn, type Family } from '@nicelion/oneroster-generator';
import type { Roster } from '#lib/roster.js';
import type { Assignment } from './enrollments';
import type { DirectoryRow } from './directory';

export type Condition = {
	key: string;
	directory: string;
	label: string;
	ids: Set<string>;
	informational?: boolean;
};

export function peopleConditions(
	roster: Roster,
	asOf: string,
	students: DirectoryRow[],
	items: Assignment[],
	families: Family[],
	scope?: string
): Condition[] {
	const current = items.filter(
		({ status, row }) => status === 'Current' && (!scope || row.schoolSourcedId === scope)
	);
	const enrolled = new Set(
		current.filter(({ row }) => row.role === 'student').map(({ row }) => row.userSourcedId)
	);
	const local = students.filter((student) => !scope || student.schools.includes(scope));
	const teachers = new Set(
		roster.roles
			.filter(
				(role) =>
					role.role === 'teacher' && (!scope || role.orgSourcedId === scope) && activeOn(role, asOf)
			)
			.map((role) => role.userSourcedId)
	);
	for (const { row } of current) if (row.role === 'teacher') teachers.delete(row.userSourcedId);
	const contacts = new Set<string>();
	for (const family of families)
		for (const link of family.relationships)
			if (link.guardian || link.role === 'parent' || link.role === 'guardian')
				contacts.add(link.studentId);
	return [
		{
			directory: 'students',
			key: 'missing-contacts',
			label: 'Students without known parents or guardians',
			informational: true,
			ids: new Set(
				local.filter((student) => !contacts.has(student.id)).map((student) => student.id)
			)
		},
		{
			directory: 'staff',
			key: 'unassigned-teachers',
			label: 'Teachers without active sections',
			ids: teachers
		},
		{
			directory: 'students',
			key: 'unassigned-students',
			label: 'Students without active classes',
			ids: new Set(
				local.filter((student) => !enrolled.has(student.id)).map((student) => student.id)
			)
		}
	];
}
