import type { AuthoredFileSet } from '@nicelion/oneroster';
import { exportFiles, type ExportFile } from './export-selection.js';

type Row<K extends ExportFile> = NonNullable<AuthoredFileSet['files'][`${K}.csv`]>['rows'][number];
export type UserRow = Row<'users'> & { grades: string[]; agentSourcedIds: string[] };
export type RoleRow = Row<'roles'>;
export type OrgRow = Row<'orgs'>;
export type AcademicSessionRow = Row<'academicSessions'>;
export type EnrollmentRow = Row<'enrollments'>;
export type EnrollmentRole = EnrollmentRow['role'];

export type Roster = {
	[K in ExportFile]: K extends 'users' ? UserRow[] : Row<K>[];
};

export function rosterRows({ files }: AuthoredFileSet): Roster {
	return {
		academicSessions: [...(files['academicSessions.csv']?.rows ?? [])],
		orgs: [...(files['orgs.csv']?.rows ?? [])],
		users: (files['users.csv']?.rows ?? []).map((user) => ({
			...user,
			grades: user.grades ?? [],
			agentSourcedIds: user.agentSourcedIds ?? []
		})),
		roles: [...(files['roles.csv']?.rows ?? [])],
		courses: [...(files['courses.csv']?.rows ?? [])],
		classes: [...(files['classes.csv']?.rows ?? [])],
		enrollments: [...(files['enrollments.csv']?.rows ?? [])]
	};
}

export function bulkFiles(roster: Roster): AuthoredFileSet {
	const files: AuthoredFileSet['files'] = {};
	for (const key of exportFiles) {
		const rows = roster[key];
		if (rows.length) Object.assign(files, { [`${key}.csv`]: { mode: 'bulk', rows } });
	}
	return { files };
}
