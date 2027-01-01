import { classTerms } from '@nicelion/oneroster-generator';
import type { Roster } from '#lib/roster.js';

export {
	activeOn as isActiveOn,
	activeEnrollment as isEnrollmentActiveOn,
	classTermEndOn
} from '@nicelion/oneroster-generator';

export function classTermDates(dataset: Pick<Roster, 'academicSessions' | 'classes'>) {
	return classTerms({
		files: {
			'academicSessions.csv': { mode: 'bulk', rows: dataset.academicSessions },
			'classes.csv': { mode: 'bulk', rows: dataset.classes }
		}
	});
}
