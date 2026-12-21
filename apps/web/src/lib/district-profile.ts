import {
	resolveConfig,
	type FamilySettings,
	type IdFormats,
	type SchoolConfig
} from '@nicelion/oneroster-generator';

/** Parse shape here, validate the submitted values through resolveConfig. */
export function parseOverrides(raw: string): Record<string, unknown> {
	const value: unknown = JSON.parse(raw.trim() || '{}');
	if (!value || typeof value !== 'object' || Array.isArray(value))
		throw Error('Expected a JSON object');
	return value as Record<string, unknown>;
}

export const familyPreferences = {
	sameSchoolProbability: 'Siblings at the same school',
	staffParents: 'Staff who are parents',
	overlappingAdults: 'Adults in multiple families',
	studentsWithoutContacts: 'Students without contacts',
	existingFamilyProbability: 'Arrivals joining existing families',
	sharedSurnameProbability: 'Siblings sharing a surname',
	hyphenatedSurnameProbability: 'Hyphenated surnames',
	maxChildren: 'Maximum children',
	maxAdults: 'Maximum adults'
} as const;

export function mergeFamilyPreferences(
	overrides: string,
	preset: string,
	preferences: Record<string, number | undefined>,
	ids: boolean,
	relationships: boolean
): Record<string, unknown> {
	const custom = parseOverrides(overrides);
	const supplied = Object.fromEntries(
		Object.entries(preferences).filter(([, value]) => value !== undefined)
	);
	return {
		...custom,
		...supplied,
		preset,
		metadata: ids || relationships ? { ids, relationships } : custom.metadata
	};
}

export const rosterCounts = {
	studentsPerSchool: { label: 'Students', defaultValue: 100 },
	teachersPerSchool: { label: 'Teachers', defaultValue: 10 },
	adminsPerSchool: { label: 'Administrators', defaultValue: 2 },
	parentsPerStudent: { label: 'Parents per student', defaultValue: 2 },
	coursesPerSchool: { label: 'Courses', defaultValue: 6 },
	classesPerSchool: { label: 'Classes', defaultValue: 12 }
} as const;

export const sourcedIdPrefixes = {
	district: 'District',
	school: 'School',
	student: 'Student',
	teacher: 'Teacher',
	admin: 'Administrator',
	parent: 'Parent',
	course: 'Course',
	class: 'Class',
	enrollment: 'Enrollment',
	role: 'Role',
	schoolYear: 'School year',
	term: 'Term'
} as const;

export const emailRoles = {
	student: 'Student',
	teacher: 'Teacher',
	admin: 'Administrator',
	parent: 'Parent'
} as const;

export type SessionDates = { title: string; startDate: string; endDate: string };
export type AcademicCalendar = SessionDates & { terms: SessionDates[] };
export const defaultCalendar: AcademicCalendar = {
	title: '2026–2027',
	startDate: '2026-08-01',
	endDate: '2027-07-01',
	terms: [{ title: 'Fall Term', startDate: '2026-08-01', endDate: '2026-12-21' }]
};

export type CountKey = keyof typeof rosterCounts;
export type PrefixKey = keyof typeof sourcedIdPrefixes;
export type EmailRole = keyof typeof emailRoles;

export const countKeys = Object.keys(rosterCounts) as CountKey[];
export const prefixKeys = Object.keys(sourcedIdPrefixes) as PrefixKey[];
export const emailRoleKeys = Object.keys(emailRoles) as EmailRole[];

export function isCoursePlanCount(key: CountKey) {
	return key === 'coursesPerSchool' || key === 'classesPerSchool';
}

export const schoolGradeLevels: readonly string[] = [
	'KG',
	'01',
	'02',
	'03',
	'04',
	'05',
	'06',
	'07',
	'08',
	'09',
	'10',
	'11',
	'12'
];
export const defaultSchoolGrades: readonly string[] = ['09', '10', '11', '12'];

export type CourseDetails = {
	scedCode?: string;
	allowGradeMismatch?: boolean;
	title: string;
	subjects?: string[];
	sections?: number;
	terms?: string[];
};

export function parseCourseSubjects(value: string): string[] {
	return value
		.split(',')
		.map((subject) => subject.trim())
		.filter(Boolean);
}

export type SchoolProfile<Value extends number | string = number> = {
	id?: string;
	overrides?: SchoolConfig['overrides'];
	name: string;
	abbreviation?: string;
	sourcedId: string;
	grades?: string[];
	counts: Record<CountKey, Value>;
	courseDetails?: CourseDetails[];
	periodsPerDay?: number;
	scheduleConflictPolicy?: SchoolConfig['scheduleConflictPolicy'];
	maxClassesPerTeacher?: number;
	teacherCapacityPolicy?: SchoolConfig['teacherCapacityPolicy'];
	maxClassSize?: number;
	coursesPerStudent?: number;
	classSizePolicy?: SchoolConfig['classSizePolicy'];
};

export type DistrictProfile<Value extends number | string = number> = {
	name: string;
	abbreviation?: string;
	seed: Value;
	familyMode?: FamilySettings['mode'];
	familyOptions?: Omit<FamilySettings, 'mode'>;
	sourcedId: string;
	schools: SchoolProfile<Value>[];
	calendar: AcademicCalendar;
	idFormats?: IdFormats;
	classTerms?: string[];
	idPrefixes: Partial<Record<PrefixKey, string>>;
	emailTemplates: Partial<Record<EmailRole, string>>;
};

export function mapRosterCounts<Value>(
	getValue: (key: CountKey) => Value
): Record<CountKey, Value> {
	return Object.fromEntries(countKeys.map((key) => [key, getValue(key)])) as Record<
		CountKey,
		Value
	>;
}

export function previewClasses(
	schools: SchoolProfile<number | string>[],
	seed: number,
	calendar: AcademicCalendar,
	classTerms?: string[]
) {
	const result = resolveConfig({
		calendar,
		defaults: { terms: classTerms },
		seed,
		schools: schools.map(
			({
				counts,
				courseDetails,
				grades,
				coursesPerStudent,
				periodsPerDay,
				scheduleConflictPolicy,
				maxClassesPerTeacher,
				teacherCapacityPolicy,
				maxClassSize,
				classSizePolicy
			}) => ({
				grades,
				coursesPerStudent,
				periodsPerDay,
				scheduleConflictPolicy,
				maxClassesPerTeacher,
				teacherCapacityPolicy,
				maxClassSize,
				classSizePolicy,
				counts: {
					teachers: Number(counts.teachersPerSchool),
					students: Number(counts.studentsPerSchool),
					classes: Number(counts.classesPerSchool),
					courses: Number(counts.coursesPerSchool)
				},
				courses:
					courseDetails &&
					Array.from({ length: Number(counts.coursesPerSchool) }, (_, index) => {
						const { title, subjects, sections, terms, scedCode, allowGradeMismatch } =
							courseDetails[index] ?? {};
						return { title, subjects, sections, terms, scedCode, allowGradeMismatch };
					})
			})
		)
	});
	return result.valid ? result.data.schools : undefined;
}

export function blankSchool(): SchoolProfile<string> {
	return {
		name: '',
		sourcedId: '',
		grades: [...defaultSchoolGrades],
		counts: mapRosterCounts((key) => String(rosterCounts[key].defaultValue))
	};
}
