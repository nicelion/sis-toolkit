import type { Roster } from '#lib/roster.js';
import type { Assignment } from './enrollments';
import type { Condition } from './conditions';

export function scheduleConflicts(roster: Roster, items: Assignment[], scope?: string) {
	const periods = new Map(roster.classes.map((section) => [section.sourcedId, section.periods]));
	const students = new Set<string>();
	const teachers = new Set<string>();
	const slots = new Map<string, Assignment[]>();
	const enrollmentIds = new Set<string>();
	for (const item of items) {
		const { row, status } = item;
		if (status !== 'Current' || (scope && row.schoolSourcedId !== scope)) continue;
		if (row.role !== 'student' && row.role !== 'teacher') continue;
		// A period label only identifies a slot within its school's timetable.
		for (const period of periods.get(row.classSourcedId) ?? []) {
			if (!period.trim()) continue;
			const key = JSON.stringify([row.userSourcedId, row.role, row.schoolSourcedId, period]);
			const group = slots.get(key) ?? [];
			group.push(item);
			slots.set(key, group);
		}
	}
	for (const group of slots.values()) {
		const { row } = group[0];
		if (group.every((item) => item.row.classSourcedId === row.classSourcedId)) continue;
		(row.role === 'student' ? students : teachers).add(row.userSourcedId);
		for (const item of group) enrollmentIds.add(item.row.sourcedId);
	}
	const conditions: Condition[] = [
		{
			directory: 'students',
			key: 'student-conflicts',
			label: 'Potential student schedule conflicts',
			ids: students
		},
		{
			directory: 'staff',
			key: 'teacher-conflicts',
			label: 'Potential teacher schedule conflicts',
			ids: teachers
		}
	];
	return { conditions, enrollmentIds };
}
