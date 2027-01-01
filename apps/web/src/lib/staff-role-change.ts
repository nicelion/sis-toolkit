import type { Roster, RoleRow } from '#lib/roster.js';
import { classTermDates, isActiveOn, isEnrollmentActiveOn } from './assignment-dates.js';
import { isStaffRole, type StaffRole } from './staff-role.js';

export type { StaffRoleChange } from '@nicelion/oneroster-generator';

export type StaffRoleChangeFields = {
	selected: boolean;
	userId: string;
	sourceRoleId: string;
	replacementRole: string;
	teachingAssignments: { enrollmentId: string; action: string }[];
};

export const teachingAssignmentFieldPrefix = 'staffRoleChange.teachingAssignments.';

export type StaffRoleRoster = Pick<
	Roster,
	'academicSessions' | 'classes' | 'enrollments' | 'roles' | 'orgs'
>;

export function activeStaffRoles(roster: Pick<StaffRoleRoster, 'roles' | 'orgs'>, date: string) {
	const staffOrgIds = new Set(
		roster.orgs
			.filter(({ type }) => type === 'school' || type === 'district')
			.map(({ sourcedId }) => sourcedId)
	);
	return roster.roles.filter(
		(row): row is RoleRow & { role: StaffRole } =>
			staffOrgIds.has(row.orgSourcedId) && isStaffRole(row.role) && isActiveOn(row, date)
	);
}

export function activeTeachingAssignments(roster: StaffRoleRoster, userId: string, date: string) {
	const terms = classTermDates(roster);
	return roster.enrollments.filter(
		(row) =>
			row.userSourcedId === userId &&
			row.role === 'teacher' &&
			isEnrollmentActiveOn(row, date, terms)
	);
}
