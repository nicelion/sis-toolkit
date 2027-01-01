import { isCalendarDate } from '#lib/calendar-date.js';
import { activeOn, type Family } from '@nicelion/oneroster-generator';
import type { Roster, RoleRow } from '#lib/roster.js';
import { isStaffRole } from '#lib/staff-role.js';

export function browseFamilies(
	families: Family[],
	roster: Roster,
	params: URLSearchParams,
	effectiveDate?: string
) {
	const requested = params.get('asOf');
	const date = requested && isCalendarDate(requested) ? requested : effectiveDate;
	const current = (role: RoleRow) => !date || activeOn(role, date);
	const users = new Map(roster.users.map((user) => [user.sourcedId, user]));
	const schools = new Map(roster.orgs.map((org) => [org.sourcedId, org.name]));
	const roles = new Map<string, RoleRow[]>();
	for (const role of roster.roles) {
		const assignments = roles.get(role.userSourcedId) ?? [];
		assignments.push(role);
		roles.set(role.userSourcedId, assignments);
	}
	function member(id: string) {
		const user = users.get(id);
		const assignments = (roles.get(id) ?? []).map((role) => ({
			...role,
			school: schools.get(role.orgSourcedId) ?? role.orgSourcedId
		}));
		return {
			id,
			name: user ? `${user.givenName} ${user.familyName}` : id,
			grades: user?.grades,
			email: user?.email,
			roles: assignments,
			schools: [...new Map(assignments.filter(current).map((r) => [r.orgSourcedId, r.school]))]
		};
	}
	const query = params.get('q')?.trim() ?? '';
	const filters = {
		blended: 'Blended families',
		crossSchool: 'Cross-school siblings',
		sharedGuardian: 'Shared guardians',
		staffParent: 'Staff parents'
	};
	const active = Object.keys(filters).filter((key) => params.has(key));
	const guardians = new Map<string, Set<string>>();
	for (const family of families) {
		for (const link of family.relationships) {
			if (!link.guardian) continue;
			const children = guardians.get(link.adultId) ?? new Set<string>();
			children.add(link.studentId);
			guardians.set(link.adultId, children);
		}
	}

	const schoolId = params.get('school');
	const school = schoolId ? { id: schoolId, name: schools.get(schoolId) ?? schoolId } : undefined;
	const matches = [];
	for (const family of families) {
		const students = family.studentIds.map(member);
		if (school && !students.some((s) => s.schools.some(([id]) => id === school.id))) continue;
		const members = [...students, ...family.adultIds.map(member)];
		if (
			query &&
			![family.id, ...members.flatMap((m) => [m.name, m.id, m.email, ...m.schools.flat()])].some(
				(value) => value?.toLowerCase().includes(query.toLowerCase())
			)
		)
			continue;
		const flags = {
			blended: family.composition === 'blended',
			crossSchool:
				students.length > 1 &&
				new Set(
					students.flatMap((student) =>
						student.roles
							.filter((r) => r.role === 'student' && current(r))
							.map((r) => r.orgSourcedId)
					)
				).size > 1,
			sharedGuardian: family.relationships.some(
				(link) => link.guardian && guardians.get(link.adultId)!.size > 1
			),
			staffParent: family.relationships.some(
				(link) =>
					roles.get(link.studentId)?.some((r) => r.role === 'student' && current(r)) &&
					roles.get(link.adultId)?.some((role) => current(role) && isStaffRole(role.role))
			)
		};
		if (Object.entries(flags).some(([key, yes]) => active.includes(key) && !yes)) continue;
		matches.push({
			id: family.id,
			composition: family.composition,
			names: students.map((student) => student.name),
			schools: [...new Set(students.flatMap((student) => student.schools.map(([, name]) => name)))]
		});
	}
	const family = families.find((f) => f.id === params.get('family'));
	function details(f: Family) {
		const students = f.studentIds.map((id) => ({
			...member(id),
			contacts: f.relationships
				.filter((link) => link.studentId === id)
				.map((link) => ({ ...link, adult: member(link.adultId) }))
		}));
		const adults = f.adultIds.map(member);
		const person = [...students, ...adults].find((m) => m.id === params.get('person'));
		const memberships = person
			? families
					.filter(
						(other) => other.adultIds.includes(person.id) || other.studentIds.includes(person.id)
					)
					.map((other) => other.id)
			: [];
		return { memberships, id: f.id, composition: f.composition, students, adults, person };
	}
	const limit = 20;
	const offset = Math.max(0, Number.parseInt(params.get('offset') ?? '0', 10) || 0);
	return {
		school,
		query,
		filters,
		active,
		offset,
		limit,
		total: matches.length,
		matches: matches.slice(offset, offset + limit),
		selected: family && details(family)
	};
}
