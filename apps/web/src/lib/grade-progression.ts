import type { RoleRow, UserRow } from '#lib/roster.js';
import { isActiveOn } from './assignment-dates.js';

export const districtGradeSequence: readonly string[] = ['09', '10', '11', '12'];
export const terminalGrade = districtGradeSequence[districtGradeSequence.length - 1];

export type GradeAdvancement = { kind: 'advance-grade'; userIds: readonly string[] };
export type Graduation = { kind: 'graduation'; userIds: readonly string[] };

export type GradeStudent = Pick<UserRow, 'sourcedId' | 'givenName' | 'familyName' | 'grades'> & {
	memberships: Pick<RoleRow, 'orgSourcedId' | 'beginDate' | 'endDate'>[];
};

export function isStudentActiveOn({ memberships }: GradeStudent, date: string) {
	return memberships.some((membership) => isActiveOn(membership, date));
}
