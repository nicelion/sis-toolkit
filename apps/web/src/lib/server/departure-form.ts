import {
	departureFieldPrefixes,
	type DepartureFields,
	type DepartureGroup,
	type DistrictDeparture
} from '#lib/district-departure.js';
import { isStaffRole } from '#lib/staff-role.js';
import { RosterInputError } from './district-roster';

export function readDepartureFields(
	read: (name: string) => string,
	group: DepartureGroup
): DepartureFields {
	const prefix = departureFieldPrefixes[group];
	return {
		selected: read(prefix) === 'on',
		orgId: read(`${prefix}.orgId`),
		qualification: read(`${prefix}.qualification`),
		count: read(`${prefix}.count`)
	};
}

export function departureOperation(
	group: DepartureGroup,
	{ orgId, count, qualification }: DepartureFields
): DistrictDeparture {
	const size = Number(count);
	if (group === 'student') {
		return { kind: 'departure', group, schoolId: orgId, grade: qualification, count: size };
	}
	if (!isStaffRole(qualification)) throw new RosterInputError('Choose a staff role.');
	return { kind: 'departure', group, orgId, role: qualification, count: size };
}
