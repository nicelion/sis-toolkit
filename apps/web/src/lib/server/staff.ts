import { activeOn } from '@nicelion/oneroster-generator';
import type { Roster, RoleRow } from '#lib/roster.js';
import { isStaffRole, staffRoleNames } from '#lib/staff-role.js';

export function staffRows(roster: Roster, asOf: string) {
	const orgs = new Map(roster.orgs.map((org) => [org.sourcedId, org]));
	const memberships = new Map<string, RoleRow[]>();
	for (const role of roster.roles) {
		const type = orgs.get(role.orgSourcedId)?.type;
		if (
			(type !== 'district' && type !== 'school') ||
			!isStaffRole(role.role) ||
			!activeOn(role, asOf)
		)
			continue;
		const roles = memberships.get(role.userSourcedId) ?? [];
		roles.push(role);
		memberships.set(role.userSourcedId, roles);
	}
	return roster.users.flatMap((user) => {
		const roles = memberships.get(user.sourcedId);
		if (!roles) return [];
		const schools = [
			...new Set(
				roles.map((role) => role.orgSourcedId).filter((id) => orgs.get(id)?.type === 'school')
			)
		];
		return [
			{
				id: user.sourcedId,
				schools,
				values: {
					Name: user.givenName + ' ' + user.familyName,
					Roles: [
						...new Set(
							roles.map((role) => (isStaffRole(role.role) ? staffRoleNames[role.role] : role.role))
						)
					].join(', '),
					Schools: schools.map((id) => orgs.get(id)?.name).join(', '),
					Email: user.email ?? '',
					sourcedId: user.sourcedId
				}
			}
		];
	});
}

export function staffProfile(roster: Roster, id: string, asOf: string, scope?: string) {
	const user = roster.users.find((user) => user.sourcedId === id);
	const roles = roster.roles.filter((role) => role.userSourcedId === id);
	if (!user || !roles.some((role) => isStaffRole(role.role))) return;
	return {
		user: {
			sourcedId: id,
			givenName: user.givenName,
			familyName: user.familyName,
			email: user.email,
			username: user.username
		},
		roles: roles
			.map((role) => {
				const org = roster.orgs.find((row) => row.sourcedId === role.orgSourcedId);
				return {
					...role,
					label: isStaffRole(role.role) ? staffRoleNames[role.role] : role.role,
					organization: org?.name ?? role.orgSourcedId,
					school: org?.type === 'school',
					status: activeOn(role, asOf)
						? 'Current'
						: role.beginDate && role.beginDate > asOf
							? 'Upcoming'
							: 'Ended'
				};
			})
			.sort((a, b) => Number(b.orgSourcedId === scope) - Number(a.orgSourcedId === scope))
	};
}
