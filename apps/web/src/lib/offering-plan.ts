import type { OfferingPlan } from './district-profile';

export type Offering = OfferingPlan['courses'][number];
export type Requirement = OfferingPlan['enrollmentRequirements'][number];

export function setRequirement(plan: OfferingPlan, id: number, grade: string, choice: string) {
	const group = plan.enrollmentRequirements[Number(choice)];
	plan.enrollmentRequirements = plan.enrollmentRequirements.filter((rule) => {
		if (rule.grade === grade)
			rule.courseSettingsIds = rule.courseSettingsIds.filter((i) => i !== id);
		return rule.courseSettingsIds.length > 0;
	});
	if (choice === 'choose-several')
		plan.enrollmentRequirements.push({ grade, kind: choice, count: 2, courseSettingsIds: [id] });
	else if (choice === 'required' || choice === 'optional' || choice === 'choose-one')
		plan.enrollmentRequirements.push({ grade, kind: choice, courseSettingsIds: [id] });
	else if (choice && group) group.courseSettingsIds.push(id);
}

export function toggleSource(
	plan: OfferingPlan,
	id: number,
	grade: string,
	fallback: OfferingPlan['populationSources']
) {
	const index = plan.populationSources.findIndex((s) => s.grade === grade);
	const source = plan.populationSources[index];
	const ids = 'courseSettingsIds' in source ? source.courseSettingsIds : [];
	const updated = ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id];
	const original = fallback.find((s) => s.grade === grade);
	plan.populationSources[index] =
		!updated.length && original && 'cohorts' in original
			? original
			: { grade, courseSettingsIds: updated };
}

export function applyCapacityChange(
	school: Pick<import('./district-profile').SchoolPlanning, 'classSizePolicy'>,
	courses: Offering[] | undefined,
	id: number | undefined,
	change: NonNullable<
		import('@nicelion/oneroster-generator').GeneratorDiagnostic['proposedChanges']
	>[number]
) {
	const course = courses?.find((c) => c.settingsId === id);
	if (!course) return false;
	if (change.policy === 'add-sections') course.sections = change.sections;
	else school.classSizePolicy = change.policy;
	return true;
}

export function offeringField(path?: string) {
	const field = path?.match(/courses\[\d+\]\.(\w+)/)?.[1];
	switch (field) {
		case 'sections':
		case 'classSize':
		case 'grades':
		case 'subjects':
		case 'instructionalCategory':
		case 'gradeWeights':
		case 'terms':
		case 'meeting':
			return field;
		case 'keepCohorts':
		case 'cohortSeats':
			return 'grouping';
		case 'gradeAllocations':
			return 'allocation';
		default:
			return 'title';
	}
}
