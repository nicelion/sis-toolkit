import type {
	FamilyChange,
	GroupAccessChange,
	SettingsChange
} from '@nicelion/oneroster-generator';
import type { Roster } from '#lib/roster.js';
import type { ClassPlacement } from './class-placement.js';
import type { DistrictDeparture } from './district-departure.js';
import type { ExportFile } from './export-selection.js';
import type { GradeAdvancement, Graduation } from './grade-progression.js';
import type { RosterArrival } from './roster-arrival.js';
import type { CopyClassSchedule, CreateSchoolYear } from './school-year-scenario.js';
import type { StaffRoleChange } from './staff-role-change.js';

export type AccessChange = {
	kind: 'access';
	userId: string;
	enabledUser: 'true' | 'false';
};

export type ClassEnrollmentChange = {
	kind: 'class-enrollment-change';
	userId: string;
	sourceEnrollmentId: string;
	destinationClassId: string;
};

export type SchoolTransfer = {
	kind: 'school-transfer';
	userId: string;
	sourceSchoolId: string;
	destinationSchoolId: string;
	destinationClassIds: readonly string[];
};

export type RosterOperation =
	| Extract<FamilyChange, { kind: 'set-family-link' | 'remove-family-link' }>
	| SettingsChange
	| AccessChange
	| GroupAccessChange
	| ClassEnrollmentChange
	| ClassPlacement
	| SchoolTransfer
	| DistrictDeparture
	| StaffRoleChange
	| GradeAdvancement
	| Graduation
	| CreateSchoolYear
	| CopyClassSchedule
	| RosterArrival;

export type RosterScenarioInput = {
	effectiveDate: string;
	operations: readonly RosterOperation[];
};

type SavedRosterOperation =
	| Exclude<RosterOperation, DistrictDeparture>
	| (DistrictDeparture & { selectedUserIds: readonly string[] });

export type RosterScenario = Omit<RosterScenarioInput, 'operations'> & {
	operations: readonly SavedRosterOperation[];
	sourceRevision: number;
	modifiedAt: string;
};

export type RosterRecordChange = {
	[File in ExportFile]: {
		file: File;
		sourcedId: string;
		before?: Roster[File][number];
		after?: Roster[File][number];
	};
}[ExportFile];
