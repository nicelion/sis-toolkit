import type { Roster } from '#lib/roster.js';
import type { Assignment } from './enrollments';

export function districtSchedule(
	roster: Roster,
	items: Assignment[],
	person: string,
	conflicts: Set<string>
) {
	const sections = new Map(roster.classes.map((row) => [row.sourcedId, row]));
	const terms = new Map(roster.academicSessions.map((row) => [row.sourcedId, row.title]));
	const teachers = new Map<string, Assignment[]>();
	for (const item of items) {
		if (
			item.row.role !== 'teacher' ||
			item.status !== 'Current' ||
			item.row.userSourcedId === person
		)
			continue;
		const id = item.row.classSourcedId;
		const group = teachers.get(id) ?? [];
		group.push(item);
		teachers.set(id, group);
	}
	const entries = items
		.filter((item) => item.row.userSourcedId === person)
		.map((item) => {
			const section = sections.get(item.row.classSourcedId);
			return {
				...item,
				conflict: conflicts.has(item.row.sourcedId),
				period: section?.periods?.join(', ') ?? '',
				term: section?.termSourcedIds.map((id) => terms.get(id) ?? id).join(', ') ?? '',
				teachers:
					item.status === 'Current'
						? (teachers
								.get(item.row.classSourcedId)
								?.map((t) => ({ name: t.name, id: t.row.userSourcedId })) ?? [])
						: []
			};
		});
	return {
		current: entries
			.filter((item) => item.status === 'Current')
			.sort(
				(a, b) =>
					a.period.localeCompare(b.period, 'en', { numeric: true }) ||
					a.term.localeCompare(b.term) ||
					a.school.localeCompare(b.school)
			),
		history: entries
			.filter((item) => item.status !== 'Current')
			.sort((a, b) => (a.row.beginDate ?? '').localeCompare(b.row.beginDate ?? ''))
	};
}
