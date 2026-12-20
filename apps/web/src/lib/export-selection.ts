import type { Kind } from '@nicelion/oneroster';

export const exportFiles = [
	'academicSessions',
	'orgs',
	'courses',
	'classes',
	'users',
	'roles',
	'enrollments'
] as const satisfies readonly Kind[];

export type ExportFile = (typeof exportFiles)[number];
export type FileCounts = Record<ExportFile, number>;

const dependencies: Record<ExportFile, ExportFile[]> = {
	academicSessions: [],
	orgs: [],
	courses: ['academicSessions', 'orgs'],
	classes: ['academicSessions', 'orgs', 'courses'],
	users: ['orgs', 'roles'],
	roles: ['orgs', 'users'],
	enrollments: ['classes', 'orgs', 'users']
};

export function resolveExportFiles(requested: readonly ExportFile[]): Set<ExportFile> {
	const included = new Set<ExportFile>();
	function include(file: ExportFile) {
		if (included.has(file)) return;
		included.add(file);
		dependencies[file].forEach(include);
	}
	requested.forEach(include);
	return included;
}

export function isExportFile(value: FormDataEntryValue): value is ExportFile {
	return exportFiles.some((file) => value === file);
}
