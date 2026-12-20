import { isCalendarDate } from '#lib/calendar-date.js';
import type { Roster } from '#lib/roster.js';

export function browseRoster(roster: Roster, query: URLSearchParams, effectiveDate?: string) {
	const schools = roster.orgs.filter((row) => row.type === 'school');
	const school = schools.find((row) => row.sourcedId === query.get('scope'));
	const firstTerm = roster.academicSessions
		.filter((row) => row.type === 'term')
		.map((row) => row.startDate)
		.sort()[0];
	const requested = query.get('asOf');
	const asOf = requested && isCalendarDate(requested) ? requested : (effectiveDate ?? firstTerm);
	return { schools, school, asOf };
}
