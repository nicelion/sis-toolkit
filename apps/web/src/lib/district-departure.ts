import type { StaffRole } from './staff-role.js';

export type DistrictDeparture = { kind: 'departure'; count: number } & (
	| { group: 'student'; schoolId: string; grade: string }
	| { group: 'staff'; orgId: string; role: StaffRole }
);

export type DepartureGroup = DistrictDeparture['group'];

export type DepartureFields = {
	selected: boolean;
	orgId: string;
	qualification: string;
	count: string;
};

export const departureFieldPrefixes = {
	student: 'studentDeparture',
	staff: 'staffDeparture'
} satisfies Record<DepartureGroup, string>;
