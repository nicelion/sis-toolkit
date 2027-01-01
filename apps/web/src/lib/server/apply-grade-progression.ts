import type { Roster } from '#lib/roster.js';
import { isStudentActiveOn, terminalGrade, type GradeStudent } from '#lib/grade-progression.js';

export function gradeStudents({ users, roles }: Roster): GradeStudent[] {
	const memberships = new Map<string, GradeStudent['memberships']>();
	for (const { role, userSourcedId, orgSourcedId, beginDate, endDate } of roles) {
		if (role !== 'student') continue;
		const history = memberships.get(userSourcedId) ?? [];
		history.push({ orgSourcedId, beginDate, endDate });
		memberships.set(userSourcedId, history);
	}
	return users.flatMap(({ sourcedId, givenName, familyName, grades }) => {
		const history = memberships.get(sourcedId);
		return history ? [{ sourcedId, givenName, familyName, grades, memberships: history }] : [];
	});
}

export function graduationCandidates(source: Roster, effectiveDate: string) {
	return gradeStudents(source)
		.filter(
			(student) =>
				student.grades.includes(terminalGrade) && isStudentActiveOn(student, effectiveDate)
		)
		.map(({ sourcedId }) => sourcedId);
}
