import type { RoleRow } from '#lib/roster.js';

export const staffRoleNames = {
	aide: 'Aide',
	counselor: 'Counselor',
	districtAdministrator: 'District administrator',
	principal: 'Principal',
	proctor: 'Proctor',
	siteAdministrator: 'Site administrator',
	systemAdministrator: 'System administrator',
	teacher: 'Teacher'
} satisfies Partial<Record<RoleRow['role'], string>>;

export type StaffRole = keyof typeof staffRoleNames;

export function isStaffRole(role: string): role is StaffRole {
	return Object.hasOwn(staffRoleNames, role);
}

export { enrollmentRoles as staffEnrollmentRoles } from '@nicelion/oneroster-generator';
