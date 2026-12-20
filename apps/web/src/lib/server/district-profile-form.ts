import { resolveConfig } from '@nicelion/oneroster-generator';
import { districtConfig } from './district-roster.js';
import {
	countKeys,
	familyPreferences,
	parseOverrides,
	defaultSchoolGrades,
	emailRoleKeys,
	isCoursePlanCount,
	mapRosterCounts,
	prefixKeys,
	rosterCounts,
	schoolGradeLevels,
	type DistrictProfile,
	type SchoolProfile
} from '#lib/district-profile.js';

export function toFormValues(profile: DistrictProfile): DistrictProfile<string> {
	return {
		...profile,
		seed: String(profile.seed),
		schools: profile.schools.map((school) => ({
			...school,
			grades: school.grades ?? [...defaultSchoolGrades],
			counts: mapRosterCounts((key) => String(school.counts[key]))
		}))
	};
}

export function readDistrictProfileForm(formData: FormData, savedSchools: SchoolProfile[] = []) {
	const text = (value: FormDataEntryValue | null | undefined) =>
		typeof value === 'string' ? value.trim() : '';
	const read = (field: string) => text(formData.get(field));
	// Each school row submits its own index so there is no separate count to trust.
	const schoolIndexes = [
		...new Set(formData.getAll('school').filter((value) => typeof value === 'string'))
	];
	const savedSchoolsById = new Map(savedSchools.map((school) => [school.id, school]));
	const termStarts = formData.getAll('calendar.termStartDate');
	const termEnds = formData.getAll('calendar.termEndDate');
	const terms = formData.getAll('calendar.termTitle').map((title, i) => ({
		title: text(title),
		startDate: text(termStarts[i]),
		endDate: text(termEnds[i])
	}));
	const choices = formData.getAll('classTerm').map((index) => terms[Number(index)]?.title ?? '');
	const familyMode = read('familyMode');
	const values: DistrictProfile<string> = {
		familyMode: familyMode === 'none' || familyMode === 'realistic' ? familyMode : 'fixed',
		name: read('name'),
		abbreviation: read('abbreviation'),
		seed: read('seed'),
		sourcedId: read('sourcedId'),
		calendar: {
			title: read('calendar.title'),
			startDate: read('calendar.startDate'),
			endDate: read('calendar.endDate'),
			terms
		},
		classTerms: choices.length ? choices : undefined,
		schools: schoolIndexes.map((index) => {
			const id = read(`school.${index}.id`) || undefined;
			const savedSchool = id ? savedSchoolsById.get(id) : undefined;
			return {
				id,
				name: read(`school.${index}.name`),
				abbreviation: read(`school.${index}.abbreviation`),
				sourcedId: read(`school.${index}.sourcedId`),
				grades: formData
					.getAll(`school.${index}.grade`)
					.filter((value) => typeof value === 'string'),
				counts: mapRosterCounts((key) => {
					if (isCoursePlanCount(key)) {
						return String(savedSchool?.counts[key] ?? rosterCounts[key].defaultValue);
					}
					return read(`school.${index}.${key}`);
				}),
				periodsPerDay: savedSchool?.periodsPerDay,
				scheduleConflictPolicy: savedSchool?.scheduleConflictPolicy,
				maxClassesPerTeacher: savedSchool?.maxClassesPerTeacher,
				teacherCapacityPolicy: savedSchool?.teacherCapacityPolicy,
				maxClassSize: savedSchool?.maxClassSize,
				coursesPerStudent: savedSchool?.coursesPerStudent,
				classSizePolicy: savedSchool?.classSizePolicy,
				courseDetails: savedSchool?.courseDetails
			};
		}),
		idFormats: readIdFormats(read),
		idPrefixes: readOptional('prefix', prefixKeys, read),
		emailTemplates: readOptional('email', emailRoleKeys, read)
	};

	if (familyMode && familyMode !== 'fixed' && familyMode !== 'realistic' && familyMode !== 'none')
		return { values, error: 'Choose a valid family mode.' };
	if (familyMode === 'realistic') {
		try {
			const options = parseOverrides(read('familyOverrides'));
			options.preset = read('familyPreset') || 'realistic';
			for (const key of Object.keys(familyPreferences)) {
				const input = read('family.' + key);
				if (input) options[key] = Number(input);
			}
			if (read('family.ids') || read('family.relationships'))
				options.metadata = {
					ids: !!read('family.ids'),
					relationships: !!read('family.relationships')
				};
			values.familyOptions = options;
		} catch {
			return { values, error: 'Enter a JSON object for family overrides.' };
		}
	}
	for (const [index, key] of schoolIndexes.entries()) {
		const field = 'school.' + key + '.overrides';
		if (!read(field)) continue;
		try {
			values.schools[index].overrides = parseOverrides(read(field));
		} catch {
			return { values, error: 'Enter a JSON object for school ' + (index + 1) + ' overrides.' };
		}
	}
	if (!values.name) return { values, error: 'Enter a district name.' };
	if (!isInteger(values.seed)) return { values, error: 'Enter a whole number for the seed.' };
	const schools: SchoolProfile[] = [];
	const names = new Set<string>();
	const schoolIds = new Set<string>();
	const sourcedIds = new Set(values.sourcedId ? [values.sourcedId] : []);
	for (const [index, school] of values.schools.entries()) {
		if (school.id) {
			if (!savedSchoolsById.has(school.id) || schoolIds.has(school.id)) {
				return {
					values,
					error: 'The school list has changed. Reopen district settings and try again.'
				};
			}
			schoolIds.add(school.id);
		}
		if (!school.name) return { values, error: `Enter a name for school ${index + 1}.` };
		if (names.has(school.name)) return { values, error: `Enter a unique name for ${school.name}.` };
		if (school.sourcedId && sourcedIds.has(school.sourcedId)) {
			return { values, error: `Enter a unique sourcedId override for ${school.name}.` };
		}
		if (countKeys.some((key) => !isInteger(school.counts[key]) || Number(school.counts[key]) < 0)) {
			return {
				values,
				error: `Enter nonnegative whole numbers for the roster sizes at ${school.name}.`
			};
		}

		const grades = school.grades ?? [];
		if (!grades.length || grades.some((grade) => !schoolGradeLevels.includes(grade))) {
			return { values, error: `Select at least one valid grade level for ${school.name}.` };
		}

		names.add(school.name);
		if (school.sourcedId) sourcedIds.add(school.sourcedId);
		schools.push({
			...school,
			grades: schoolGradeLevels.filter((grade) => grades.includes(grade)),
			counts: mapRosterCounts((key) => Number(school.counts[key]))
		});
	}

	const profile = { ...values, seed: Number(values.seed), schools } satisfies DistrictProfile;
	const preview = resolveConfig(districtConfig(profile));
	if (!preview.valid)
		return {
			values,
			error: preview.diagnostics
				.map((d) => [d.path, d.message].filter(Boolean).join(' · '))
				.join(' ')
		};
	return {
		profile,
		editSchoolIndex: schoolIndexes.indexOf(read('editSchool'))
	};
}

function isInteger(value: string): boolean {
	return /^-?\d+$/.test(value) && Number.isSafeInteger(Number(value));
}

function readOptional<Key extends string>(
	group: string,
	keys: Key[],
	read: (field: string) => string
): Partial<Record<Key, string>> {
	const result: Partial<Record<Key, string>> = {};
	for (const key of keys) {
		const value = read(`${group}.${key}`);
		if (value) result[key] = value;
	}
	return result;
}

function readIdFormats(read: (field: string) => string) {
	const formats: NonNullable<DistrictProfile['idFormats']> = {};
	for (const key of prefixKeys) {
		const kind = read('format.' + key);
		if (!kind || kind === 'default') continue;
		if (kind === 'uuid') {
			formats[key] = { kind };
			continue;
		}
		const range = {};
		for (const field of ['start', 'end', 'padding']) {
			const value = read(field + '.' + key);
			if (value) Object.assign(range, { [field]: Number(value) });
		}
		formats[key] =
			kind === 'sequence'
				? { kind, prefix: read('sequencePrefix.' + key), ...range }
				: { kind: 'template', template: read('template.' + key), ...range };
	}
	return formats;
}
