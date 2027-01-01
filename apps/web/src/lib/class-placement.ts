import type { Roster, RoleRow } from '#lib/roster.js';
import { isActiveOn } from './assignment-dates.js';
import { isStaffRole, staffEnrollmentRoles } from './staff-role.js';

export type ClassPlacement = {
	kind: 'class-placement';
	userId: string;
	schoolId: string;
	role: RoleRow['role'];
	classIds: readonly string[];
};

export type ClassPlacementFields = {
	userId: string;
	schoolId: string;
	role: string;
	classIds: string[];
};

export function placementEnrollmentRole(role: string) {
	return role === 'student'
		? 'student'
		: isStaffRole(role)
			? staffEnrollmentRoles[role]
			: undefined;
}

export function activePlacementRoles(roster: Pick<Roster, 'orgs' | 'roles'>, date: string) {
	const schools = new Set(
		roster.orgs.filter(({ type }) => type === 'school').map(({ sourcedId }) => sourcedId)
	);
	return roster.roles.filter(
		(row) =>
			schools.has(row.orgSourcedId) && placementEnrollmentRole(row.role) && isActiveOn(row, date)
	);
}
