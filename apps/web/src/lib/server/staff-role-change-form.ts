import { isStaffRole } from '#lib/staff-role.js';
import {
	teachingAssignmentFieldPrefix,
	type StaffRoleChangeFields,
	type StaffRoleChange
} from '#lib/staff-role-change.js';
import { RosterInputError } from './district-roster';

export function readStaffRoleChangeFields(
	fields: FormData,
	read: (name: string) => string
): StaffRoleChangeFields {
	return {
		selected: read('staffRoleChange') === 'on',
		userId: read('staffRoleChange.userId'),
		sourceRoleId: read('staffRoleChange.sourceRoleId'),
		replacementRole: read('staffRoleChange.replacementRole'),
		teachingAssignments: [...fields.entries()].flatMap(([name, value]) =>
			name.startsWith(teachingAssignmentFieldPrefix)
				? [
						{
							enrollmentId: name.slice(teachingAssignmentFieldPrefix.length),
							action: typeof value === 'string' ? value : ''
						}
					]
				: []
		)
	};
}

export function staffRoleChangeOperation(fields: StaffRoleChangeFields): StaffRoleChange {
	const { userId, sourceRoleId, replacementRole, teachingAssignments } = fields;
	if (!isStaffRole(replacementRole)) {
		throw new RosterInputError('Choose a replacement Staff role.');
	}
	return {
		kind: 'staff-role-change',
		userId,
		sourceRoleId,
		replacementRole,
		teachingAssignments: teachingAssignments.map(({ enrollmentId, action }) => {
			if (action !== 'end' && action !== 'continue') {
				throw new RosterInputError('Choose End or Continue for each active teaching assignment.');
			}
			return { enrollmentId, action };
		})
	};
}
