import { generateStaff, generateStudents, type Operation } from '@nicelion/oneroster-generator';
import { departureSelection } from './apply-district-departure';
import { districtGradeSequence } from '#lib/grade-progression.js';
import type { RosterOperation, RosterScenario } from '#lib/roster-scenario.js';

export function generatorOperation(operation: RosterScenario['operations'][number]): Operation {
	switch (operation.kind) {
		case 'advance-grade':
		case 'graduation':
			return {
				kind: operation.kind,
				users: { ids: operation.userIds },
				gradeOrder: districtGradeSequence
			};
		case 'departure':
			return {
				kind: 'departure',
				users: { ...departureSelection(operation), resolvedIds: operation.selectedUserIds }
			};
		case 'arrival': {
			const batch = {
				school: operation.schoolId,
				count: operation.count,
				classIds: [...operation.classIds]
			};
			return operation.group === 'student'
				? generateStudents({
						...batch,
						grade: operation.grade,
						family: operation.familyId
							? { strategy: 'existing', familyId: operation.familyId }
							: undefined,
						parentsPerStudent: operation.parentsPerStudent
					})
				: generateStaff({ ...batch, role: operation.role });
		}
		case 'set-family-link':
		case 'remove-family-link':
		case 'settings':
		case 'school-transfer':
		case 'class-enrollment-change':
		case 'staff-role-change':
		case 'class-placement':
		case 'create-school-year':
		case 'copy-class-schedule':
		case 'access':
			return operation;
	}
}

// The original harness executed these phases regardless of form submission order.
export function dependencyOrder<T extends RosterOperation>(operations: readonly T[]): T[] {
	const phase = ({ kind }: RosterOperation) => {
		switch (kind) {
			case 'create-school-year':
				return 0;
			case 'copy-class-schedule':
				return 1;
			case 'graduation':
			case 'departure':
				return 3;
			default:
				return 2;
		}
	};
	return [...operations].sort((a, b) => phase(a) - phase(b));
}
