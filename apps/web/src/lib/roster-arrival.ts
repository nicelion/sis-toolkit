import type { StaffRole } from './staff-role.js';

export type RosterArrival = {
	kind: 'arrival';
	schoolId: string;
	count: number;
	classIds: readonly string[];
} & (
	| { group: 'student'; grade: string; familyId?: string; parentsPerStudent?: number }
	| { group: 'staff'; role: StaffRole }
);

export type ArrivalGroup = RosterArrival['group'];
export type ArrivalFields = {
	selected: boolean;
	schoolId: string;
	qualification: string;
	count: string;
	parentsPerStudent: string;
	classIds: string[];
};

export const arrivalFieldPrefixes = {
	student: 'studentArrival',
	staff: 'staffArrival'
} satisfies Record<ArrivalGroup, string>;
