import type { ClassEnrollmentChange, RosterOperation, SchoolTransfer } from './roster-scenario.js';

export function readStudentMovementFields(fields: FormData) {
	const read = (name: string) => {
		const value = fields.get(name);
		return typeof value === 'string' ? value : '';
	};
	return {
		sectionChange: fields.get('sectionChange') === 'on',
		sectionStudentId: read('sectionChange.userId'),
		sourceEnrollmentId: read('sectionChange.sourceEnrollmentId'),
		sectionClassId: read('sectionChange.destinationClassId'),
		schoolTransfer: fields.get('schoolTransfer') === 'on',
		transferStudentId: read('schoolTransfer.userId'),
		sourceSchoolId: read('schoolTransfer.sourceSchoolId'),
		destinationSchoolId: read('schoolTransfer.destinationSchoolId'),
		destinationClassIds: fields
			.getAll('schoolTransfer.destinationClassIds')
			.filter((part): part is string => typeof part === 'string')
	};
}

export type StudentMovementFields = ReturnType<typeof readStudentMovementFields>;

export function studentMovementOperations(fields: StudentMovementFields) {
	const operations: RosterOperation[] = [];
	if (fields.sectionChange) {
		operations.push({
			kind: 'class-enrollment-change',
			userId: fields.sectionStudentId,
			sourceEnrollmentId: fields.sourceEnrollmentId,
			destinationClassId: fields.sectionClassId
		} satisfies ClassEnrollmentChange);
	}
	if (fields.schoolTransfer) {
		operations.push({
			kind: 'school-transfer',
			userId: fields.transferStudentId,
			sourceSchoolId: fields.sourceSchoolId,
			destinationSchoolId: fields.destinationSchoolId,
			destinationClassIds: fields.destinationClassIds
		} satisfies SchoolTransfer);
	}
	return operations;
}
