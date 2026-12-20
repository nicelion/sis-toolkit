import {
	restoreRevision,
	type Result,
	generateBaseline,
	type DistrictConfig
} from '@nicelion/oneroster-generator';
import { createOneRoster, type Diagnostic } from '@nicelion/oneroster';
import { bulkFiles, type Roster } from '#lib/roster.js';
import { defaultSchoolGrades, type DistrictProfile } from '#lib/district-profile.js';

export class RosterInputError extends Error {}

export const binding = createOneRoster({ version: '1.2' });

export function validationMessage(errors: Diagnostic[]): string {
	const first = errors.find((d) => d.severity === 'error')!;
	return [first.file, first.record && `row ${first.record}`, first.field, first.message]
		.filter(Boolean)
		.join(' · ');
}

export function districtConfig(profile: DistrictProfile): DistrictConfig {
	return {
		seed: profile.seed,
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
		schools: profile.schools.map(
			({
				name,
				overrides,
				sourcedId,
				abbreviation,
				counts,
				grades,
				courseDetails,
				periodsPerDay,
				scheduleConflictPolicy,
				maxClassesPerTeacher,
				teacherCapacityPolicy,
				maxClassSize,
				coursesPerStudent,
				classSizePolicy
			}) => {
				return {
					name,
					overrides,
					periodsPerDay,
					scheduleConflictPolicy,
					maxClassesPerTeacher,
					teacherCapacityPolicy,
					maxClassSize,
					coursesPerStudent,
					classSizePolicy,
					sourcedId: sourcedId || undefined,
					abbreviation: abbreviation || undefined,
					grades: grades ?? [...defaultSchoolGrades],
					counts: {
						students: counts.studentsPerSchool,
						teachers: counts.teachersPerSchool,
						admins: counts.adminsPerSchool,
						parentsPerStudent:
							!profile.familyMode || profile.familyMode === 'fixed'
								? counts.parentsPerStudent
								: undefined,
						courses: counts.coursesPerSchool,
						classes: counts.classesPerSchool
					},
					courses:
						courseDetails &&
						Array.from(
							{ length: counts.coursesPerSchool },
							(_, index) => courseDetails[index] ?? {}
						)
				};
			}
		),
		idFormats: profile.idFormats,
		calendar: profile.calendar,
		idPrefixes: profile.idPrefixes
	};
}

export function generateDistrictBaseline(profile: DistrictProfile) {
	return requireResult(generateBaseline(districtConfig(profile)));
}

export function requireResult<T>(result: Result<T>): T {
	if (!result.valid)
		throw new RosterInputError(
			result.diagnostics.map((d) => [d.path, d.message].filter(Boolean).join(' · ')).join(' ')
		);
	return result.data;
}

export function districtBulk(dataset: Roster) {
	const district = dataset.orgs.find((org) => org.type === 'district');
	return {
		...bulkFiles(dataset),
		manifest: { 'source.systemName': district?.name, 'source.systemCode': district?.sourcedId }
	};
}

export function savedBaseline(profile: DistrictProfile, dataset: Roster) {
	const config = districtConfig(profile);
	const district = dataset.orgs.find((org) => org.type === 'district');
	const schools = dataset.orgs.filter((org) => org.type === 'school');
	config.district = { ...config.district, sourcedId: district?.sourcedId };
	config.schools = schools.map((org) => {
		const plan =
			config.schools?.find((school) => school.sourcedId === org.sourcedId) ??
			config.schools?.find((school) => !school.sourcedId && school.name === org.name);
		return { ...plan, name: org.name, sourcedId: org.sourcedId };
	});
	return requireResult(restoreRevision(districtBulk(dataset), config));
}
