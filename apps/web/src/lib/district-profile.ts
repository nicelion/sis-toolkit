import {
	resolveConfig,
	identifySettings,
	listSchoolTemplates,
	resolveSchoolTemplate,
	type SchoolTemplateInput,
	type FamilySettings,
	type IdFormats,
	type DistrictConfig,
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

export const planningFields = [
	'staffing',
	'qualificationPolicy',
	'teacherWorkload',
	'periodsPerDay',
	'bellSchedule',
	'maxClassesPerTeacher',
	'teacherCapacityPolicy',
	'maxClassSize',
	'classSizePolicy',
	'scheduleConflictPolicy',
	'courseLoads',
	'studentPrograms',
	'placementLocks'
] as const;
export type SchoolPlanning = Pick<SchoolConfig, (typeof planningFields)[number]>;
export type DistrictPlanning = Pick<
	DistrictConfig,
	'scheduling' | 'sharedTeachers' | 'visitingStudents' | 'strictWarnings'
>;
export type PlanningDraft = DistrictPlanning & {
	school: SchoolPlanning;
	teachers: number;
	overrides: SchoolConfig['overrides'];
};
export type OfferingPlan = Required<
	Pick<SchoolConfig, 'courses' | 'populationSources' | 'enrollmentRequirements'>
>;
export type CourseCatalog = NonNullable<DistrictConfig['courseCatalog']>;
export type SchoolProfile<Value extends number | string = number> = {
	id?: string;
	settingsId?: number;
	setup?: SchoolSetup;
	overrides?: SchoolConfig['overrides'];
	name: string;
	abbreviation?: string;
	sourcedId: string;
	grades?: string[];
	counts: Record<CountKey, Value>;
	offerings?: OfferingPlan;
	nextCourseId?: number;
	planning?: SchoolPlanning;
	courseDetails?: CourseDetails[];
	periodsPerDay?: number;
	scheduleConflictPolicy?: SchoolConfig['scheduleConflictPolicy'];
	maxClassesPerTeacher?: number;
	teacherCapacityPolicy?: SchoolConfig['teacherCapacityPolicy'];
	maxClassSize?: number;
	coursesPerStudent?: number;
	classSizePolicy?: SchoolConfig['classSizePolicy'];
};

export type DistrictProfile<Value extends number | string = number> = DistrictPlanning & {
	seeds?: DistrictConfig['seeds'];
	courseCatalog?: CourseCatalog;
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
	classTerms?: string[],
	courseCatalog?: CourseCatalog
) {
	const result = resolveConfig({
		calendar,
		courseCatalog,
		defaults: { terms: classTerms },
		seed,
		schools: withSchoolIds(schools).map((school, i) => schoolConfig(school, i, false, true))
	});
	return result.valid ? result.data.schools : undefined;
}

// Keep legacy student-only profiles unchanged. New rows are appended, even after deletions.
export function withSchoolIds<T extends number | string>(schools: SchoolProfile<T>[]) {
	let next = Math.max(-1, ...schools.map((s) => s.settingsId ?? -1)) + 1;
	if (next === 0) {
		if (!schools.some((s) => s.setup?.mode === 'course')) return schools;
		const identified = identifySettings({ schools: schools.map(() => ({})) });
		if (identified.valid)
			return schools.map((school, i) => ({
				...school,
				settingsId: identified.data.schools?.[i].settingsId
			}));
	}
	return schools.map((school) => ({ ...school, settingsId: school.settingsId ?? next++ }));
}

export const presets = listSchoolTemplates();
export type SchoolSetup = {
	mode: 'student' | 'course';
	template: SchoolTemplateInput['template'];
	classrooms?: number;
	classSize?: number;
	core?: string;
	specials?: string;
	sources: Record<string, { subject: string; sections?: number; seats?: number }>;
};
export function defaultSetup(): SchoolSetup {
	return { mode: 'student', template: 'custom', sources: {} };
}

export function expandTemplate(
	profile: SchoolProfile<number | string>,
	index: number,
	variation?: SchoolTemplateInput['variation']
) {
	const { template, classrooms, classSize, core, specials } = profile.setup ?? defaultSetup();
	return resolveSchoolTemplate({
		variation,
		template,
		settingsId: profile.settingsId ?? index,
		grades: profile.grades,
		school: {
			classrooms,
			classSize,
			core: core?.trim() ? parseCourseSubjects(core) : undefined,
			specials: specials?.trim() ? parseCourseSubjects(specials) : undefined
		}
	});
}

export function schoolConfig(
	profile: SchoolProfile<number | string>,
	index: number,
	fixedFamilies: boolean,
	preview = false
): SchoolConfig {
	const {
		name,
		sourcedId,
		abbreviation,
		overrides,
		grades,
		counts,
		courseDetails,
		periodsPerDay,
		scheduleConflictPolicy,
		maxClassesPerTeacher,
		teacherCapacityPolicy,
		maxClassSize,
		coursesPerStudent,
		classSizePolicy
	} = profile;
	const common = {
		settingsId: profile.settingsId,
		placementLocks: profile.planning?.placementLocks,
		...(!preview && {
			name,
			sourcedId: sourcedId || undefined,
			abbreviation: abbreviation || undefined,
			overrides
		}),
		grades: grades ?? [...defaultSchoolGrades],
		periodsPerDay,
		scheduleConflictPolicy,
		maxClassesPerTeacher,
		teacherCapacityPolicy,
		maxClassSize,
		coursesPerStudent,
		classSizePolicy
	};
	const people = {
		admins: Number(counts.adminsPerSchool),
		parentsPerStudent: fixedFamilies ? Number(counts.parentsPerStudent) : undefined
	};
	if (profile.setup?.mode === 'course') {
		const result = expandTemplate(profile, index);
		// The editor reports template diagnostics before saving. Incomplete edits invalidate live totals.
		if (!result.valid) return { ...common, grades: [] };
		const { school } = result.data;
		school.populationSources = school.populationSources?.map((source) => {
			const choice = profile.setup?.sources[source.grade];
			if (!choice?.subject) return source;
			const course = school.courses?.find(
				(c) => c.grades?.includes(source.grade) && c.subjects?.includes(choice.subject)
			);
			if (course) {
				course.sections = choice.sections;
				course.classSize = { exact: choice.seats ?? 0 };
			}
			return {
				grade: source.grade,
				courseSettingsIds: course?.settingsId === undefined ? [] : [course.settingsId]
			};
		});
		return {
			...common,
			...school,
			...profile.offerings,
			...profile.planning,
			enrollmentRequirements: profile.offerings?.enrollmentRequirements.length
				? profile.offerings.enrollmentRequirements
				: school.enrollmentRequirements,
			counts:
				profile.planning?.staffing === 'explicit'
					? { ...people, teachers: Number(counts.teachersPerSchool) }
					: people
		};
	}
	return {
		...common,
		counts: {
			...people,
			students: Number(counts.studentsPerSchool),
			teachers: Number(counts.teachersPerSchool),
			courses: Number(counts.coursesPerSchool),
			classes: Number(counts.classesPerSchool)
		},
		courses:
			courseDetails &&
			Array.from({ length: Number(counts.coursesPerSchool) }, (_, i) => courseDetails[i] ?? {})
	};
}

export function blankSchool(): SchoolProfile<string> {
	return {
		name: '',
		sourcedId: '',
		grades: [...defaultSchoolGrades],
		counts: mapRosterCounts((key) => String(rosterCounts[key].defaultValue))
	};
}
export function districtConfig(profile: DistrictProfile): DistrictConfig {
	return {
		seed: profile.seed,
		seeds: profile.seeds,
		scheduling: profile.scheduling,
		visitingStudents: profile.visitingStudents,
		strictWarnings: profile.strictWarnings,
		sharedTeachers: profile.sharedTeachers,
		courseCatalog: profile.courseCatalog,
		families: profile.familyMode
			? { ...profile.familyOptions, mode: profile.familyMode }
			: undefined,
		systemName: profile.name,
		systemCode: profile.sourcedId || undefined,
		defaults: { emails: profile.emailTemplates, terms: profile.classTerms },
		district: {
			name: profile.name,
			sourcedId: profile.sourcedId || undefined,
			abbreviation: profile.abbreviation || undefined
		},
		schools: profile.schools.map((school, index) =>
			schoolConfig(school, index, !profile.familyMode || profile.familyMode === 'fixed')
		),
		idFormats: profile.idFormats,
		calendar: profile.calendar,
		idPrefixes: profile.idPrefixes
	};
}
