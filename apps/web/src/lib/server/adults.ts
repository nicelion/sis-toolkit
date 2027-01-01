import { activeOn, type Family } from '@nicelion/oneroster-generator';
import type { Roster } from '#lib/roster.js';

function isContact(role: string) {
	return ['parent', 'guardian', 'relative'].includes(role);
}

export function schoolMemberships(
	roster: Roster,
	names: Map<string, string>,
	asOf: string,
	accept: (role: string) => boolean
) {
	const memberships = new Map<string, Set<string>>();
	for (const role of roster.roles) {
		if (!accept(role.role)) continue;
		const ids = memberships.get(role.userSourcedId) ?? new Set<string>();
		if (names.has(role.orgSourcedId) && (!asOf || activeOn(role, asOf))) ids.add(role.orgSourcedId);
		memberships.set(role.userSourcedId, ids);
	}
	return memberships;
}

export function adultRows(roster: Roster, schools: Roster['orgs'], asOf: string) {
	const names = new Map(schools.map((s) => [s.sourcedId, s.name]));
	const memberships = schoolMemberships(roster, names, asOf, isContact);
	return roster.users
		.filter((u) => memberships.get(u.sourcedId)?.size)
		.map((user) => {
			const ids = [...memberships.get(user.sourcedId)!];
			return {
				id: user.sourcedId,
				schools: ids,
				values: {
					Name: user.givenName + ' ' + user.familyName,
					Schools: ids.map((id) => names.get(id)).join(', '),
					Email: user.email ?? '',
					sourcedId: user.sourcedId
				}
			};
		});
}

export function familyConnections(
	roster: Roster,
	families: Family[],
	id: string,
	adult: boolean,
	asOf: string,
	scope?: string
) {
	const users = new Map(roster.users.map((u) => [u.sourcedId, u]));
	const user = users.get(id);
	if (!user) return;
	const names = new Map(
		roster.orgs.filter((s) => s.type === 'school').map((s) => [s.sourcedId, s.name])
	);
	const adults = schoolMemberships(roster, names, asOf, isContact);
	const students = schoolMemberships(roster, names, asOf, (role) => role === 'student');
	if (!(adult ? adults : students).has(id)) return;
	function member(id: string, isAdult: boolean) {
		const u = users.get(id);
		const ids = (isAdult ? adults : students).get(id) ?? new Set<string>();
		return {
			id,
			name: u ? u.givenName + ' ' + u.familyName : id,
			email: u?.email,
			local: !!scope && ids.has(scope),
			schools: [...ids].map((key) => names.get(key))
		};
	}
	function localFirst(a: { local: boolean }, b: { local: boolean }) {
		return Number(b.local) - Number(a.local);
	}
	const memberships = families.filter((f) => (adult ? f.adultIds : f.studentIds).includes(id));
	const pairs = new Map<string, Family['relationships'][number] | undefined>();
	for (const family of memberships)
		for (const link of family.relationships) {
			if ((adult ? link.adultId : link.studentId) === id)
				pairs.set(adult ? link.studentId : link.adultId, link);
		}
	// Older snapshots can carry explicit OneRoster agent links without family metadata.
	const agents = new Set(user.agentSourcedIds);
	for (const other of roster.users) {
		if (
			(adult ? students : adults).has(other.sourcedId) &&
			!pairs.has(other.sourcedId) &&
			(agents.has(other.sourcedId) || other.agentSourcedIds.includes(id))
		)
			pairs.set(other.sourcedId, undefined);
	}
	const links = [...pairs]
		.map(([key, link]) => ({
			...member(key, !adult),
			relationship: link?.relationship,
			guardian: link?.guardian
		}))
		.sort(localFirst);
	const siblings = adult
		? []
		: (memberships[0]?.studentIds ?? [])
				.filter((key) => key !== id)
				.map((key) => member(key, false))
				.sort(localFirst);
	return {
		person: member(id, adult),
		adult,
		links,
		siblings,
		families: memberships.map((f) => f.id)
	};
}
