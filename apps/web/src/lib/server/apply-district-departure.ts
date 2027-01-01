import { selectUsers, type UserSelection } from '@nicelion/oneroster-generator';
import { bulkFiles, type Roster } from '#lib/roster.js';
import { type DistrictDeparture } from '#lib/district-departure.js';
import { isStaffRole } from '#lib/staff-role.js';
import { RosterInputError, requireResult } from './district-roster';

export function departureSelection(operation: DistrictDeparture): UserSelection {
	const scope =
		operation.group === 'student'
			? { schoolId: operation.schoolId, role: 'student', grade: operation.grade }
			: { orgId: operation.orgId, role: operation.role };
	return { ...scope, count: operation.count, order: 'sourcedId' };
}

export function selectDistrictDepartures(
	dataset: Roster,
	operation: DistrictDeparture,
	effectiveDate: string
) {
	if (!Number.isSafeInteger(operation.count) || operation.count < 1) {
		throw new RosterInputError('Enter a positive whole-person departure count.');
	}

	const students = operation.group === 'student';
	const orgId = students ? operation.schoolId : operation.orgId;
	const org = dataset.orgs.find(({ sourcedId }) => sourcedId === orgId);
	if (!org || (org.type !== 'school' && (students || org.type !== 'district'))) {
		throw new RosterInputError('Choose a school or district from this roster.');
	}
	if (students ? !operation.grade : !isStaffRole(operation.role)) {
		throw new RosterInputError(students ? 'Choose a grade.' : 'Choose a staff role.');
	}

	const result = selectUsers(bulkFiles(dataset), departureSelection(operation), effectiveDate);
	const eligibleCount = result.diagnostics.find(
		(issue) => issue.code === 'insufficient_candidates'
	)?.eligibleCount;
	if (eligibleCount !== undefined) {
		const group = students ? 'students' : 'staff members';
		throw new RosterInputError(
			`Requested ${operation.count} departures. Eligible ${group} in the selected group: ${eligibleCount}.`
		);
	}

	return requireResult(result).resolvedIds;
}
