import {
	identifySettings,
	resolveConfig,
	type SchoolTemplateInput
} from '@nicelion/oneroster-generator';
import {
	districtConfig,
	planningFields,
	type PlanningDraft,
	type SchoolPlanning,
	expandTemplate,
	type SchoolProfile,
	type SchoolSetup,
	type DistrictProfile,
	type OfferingPlan,
	type CourseCatalog
} from './district-profile';

const reusable = planningFields.filter(
	(key) => key !== 'studentPrograms' && key !== 'placementLocks'
);
export type Template = {
	planning?: Pick<SchoolPlanning, (typeof reusable)[number]>;
	teachers?: number;
	version: 1;
	grades: string[];
	setup: Omit<SchoolSetup, 'sources'>;
	offerings: OfferingPlan;
	catalog: CourseCatalog;
};

export function capture(
	school: SchoolProfile,
	plan: OfferingPlan,
	catalog: CourseCatalog,
	draft: PlanningDraft
): Template {
	const { template, classrooms, classSize, core, specials } = school.setup!;
	const { courses, populationSources, enrollmentRequirements } = plan;
	return {
		version: 1,
		planning: Object.fromEntries(reusable.map((key) => [key, draft.school[key]])),
		teachers: draft.school.staffing === 'explicit' ? draft.teachers : undefined,
		grades: school.grades!,
		setup: { mode: 'course', template, classrooms, classSize, core, specials },
		offerings: { courses, populationSources, enrollmentRequirements },
		catalog: catalog.filter((c) => courses.some((o) => o.catalogId === c.settingsId))
	};
}

function only(value: object, keys: string[]) {
	if (!value || Object.keys(value).some((key) => !keys.includes(key)))
		throw Error('Unexpected template fields. Import a school configuration without identities.');
}
export function parseTemplate(json: string): Template {
	const value = JSON.parse(json) as Template;
	only(value, ['version', 'grades', 'setup', 'offerings', 'catalog', 'planning', 'teachers']);
	if (value.planning !== undefined) only(value.planning, reusable);
	if (value.teachers !== undefined && (!Number.isSafeInteger(value.teachers) || value.teachers < 0))
		throw Error('Enter a nonnegative teacher count.');
	const { grades, setup, offerings, catalog } = value;
	only(setup, ['mode', 'template', 'classrooms', 'classSize', 'core', 'specials']);
	only(offerings, ['courses', 'populationSources', 'enrollmentRequirements']);
	if (
		value.version !== 1 ||
		setup.mode !== 'course' ||
		!Array.isArray(grades) ||
		!grades.length ||
		typeof setup.template !== 'string' ||
		!Array.isArray(catalog) ||
		![offerings.courses, offerings.populationSources, offerings.enrollmentRequirements].every(
			Array.isArray
		)
	)
		throw Error('Expected a version 1 course-driven school template.');
	const result = identifySettings({
		schools: [{ grades, ...offerings, ...value.planning }],
		courseCatalog: catalog
	});
	if (!result.valid) throw Error(result.diagnostics.map((d) => d.message).join(' '));
	return value;
}

export function applyTemplate(
	district: DistrictProfile,
	value: Template,
	targets: string[],
	variation?: SchoolTemplateInput['variation']
) {
	if (!targets.length || targets.some((id) => !district.schools.some((s) => s.id === id)))
		throw Error('Select destination schools.');
	const courseCatalog = [...(district.courseCatalog ?? [])];
	const mapped = new Map<number, number>();
	for (const entry of value.catalog) {
		let id = entry.settingsId;
		const existing = courseCatalog.find((c) => c.settingsId === id);
		if (existing && JSON.stringify(existing) === JSON.stringify(entry)) continue;
		if (existing) id = Math.max(...courseCatalog.map((c) => c.settingsId)) + 1;
		mapped.set(entry.settingsId, id);
		courseCatalog.push({ ...entry, settingsId: id });
	}
	const schools = district.schools.map((school, index) => {
		if (!school.id || !targets.includes(school.id)) return school;
		const next = {
			...school,
			grades: value.grades,
			planning: value.planning
				? {
						...value.planning,
						studentPrograms: school.planning?.studentPrograms,
						placementLocks: school.planning?.placementLocks
					}
				: school.planning,
			counts:
				value.teachers === undefined
					? school.counts
					: { ...school.counts, teachersPerSchool: value.teachers },
			setup: { ...value.setup, sources: {} },
			offerings: value.offerings
		};
		const defaults = expandTemplate(next, index);
		const varied = expandTemplate(next, index, variation);
		if (!defaults.valid || !varied.valid)
			throw Error('Check the template, grades, seed and variation percent.');
		// Vary inherited cohorts and recommended sections together. Preserve explicit allocations.
		const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
		const populationSources = value.offerings.populationSources.map((s) => {
			const i = defaults.data.school.populationSources!.findIndex((p) => p.grade === s.grade);
			return variation && equal(s, defaults.data.school.populationSources![i])
				? varied.data.school.populationSources![i]
				: s;
		});
		const courses = value.offerings.courses.map((course) => {
			const i = defaults.data.school.courses!.findIndex((c) => c.settingsId === course.settingsId);
			const sections =
				variation && i >= 0 && course.sections === defaults.data.school.courses![i].sections
					? varied.data.school.courses![i].sections
					: course.sections;
			return {
				...course,
				sections,
				catalogId:
					course.catalogId === undefined
						? undefined
						: (mapped.get(course.catalogId) ?? course.catalogId)
			};
		});
		return { ...next, offerings: { ...value.offerings, courses, populationSources } };
	});
	const profile = { ...district, courseCatalog, schools };
	const preview = resolveConfig(districtConfig(profile));
	if (!preview.valid) throw Error(preview.diagnostics.map((d) => d.message).join(' '));
	return {
		profile,
		titles: value.offerings.courses.map(
			(c) =>
				c.title ??
				value.catalog.find((entry) => entry.settingsId === c.catalogId)?.title ??
				c.scedCode
		),
		impact: preview.data.schools.flatMap((s, i) =>
			targets.includes(schools[i].id!) ? [{ name: schools[i].name, ...s.counts }] : []
		)
	};
}
