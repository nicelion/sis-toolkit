import { isStaffRole } from '#lib/staff-role.js';
import {
	arrivalFieldPrefixes,
	type ArrivalFields,
	type ArrivalGroup,
	type RosterArrival
} from '#lib/roster-arrival.js';
import { RosterInputError } from './district-roster';

export function readArrivalFields(fields: FormData, group: ArrivalGroup): ArrivalFields {
	const prefix = arrivalFieldPrefixes[group];
	const read = (key: string) => {
		const value = fields.get(`${prefix}.${key}`);
		return typeof value === 'string' ? value : '';
	};
	return {
		selected: fields.get(prefix) === 'on',
		schoolId: read('schoolId'),
		qualification: read('qualification'),
		count: read('count'),
		parentsPerStudent: read('parentsPerStudent'),
		classIds: fields.getAll(`${prefix}.classIds`).filter((value) => typeof value === 'string')
	};
}

export function arrivalOperation(
	group: ArrivalGroup,
	{ schoolId, qualification, count, parentsPerStudent, classIds }: ArrivalFields
): RosterArrival {
	const operation = { kind: 'arrival', schoolId, count: Number(count), classIds } as const;
	if (group === 'student')
		return {
			...operation,
			group,
			grade: qualification,
			parentsPerStudent: parentsPerStudent ? Number(parentsPerStudent) : undefined
		};
	if (!isStaffRole(qualification)) throw new RosterInputError('Choose a staff role.');
	return { ...operation, group, role: qualification };
}
