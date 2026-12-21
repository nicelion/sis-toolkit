import { restoreRevision, type Result, generateBaseline } from '@nicelion/oneroster-generator';
import { createOneRoster, type Diagnostic } from '@nicelion/oneroster';
import { bulkFiles, type Roster } from '#lib/roster.js';
import { districtConfig, type DistrictProfile } from '#lib/district-profile.js';

export class RosterInputError extends Error {}

export const binding = createOneRoster({ version: '1.2' });

export function validationMessage(errors: Diagnostic[]): string {
	const first = errors.find((d) => d.severity === 'error')!;
	return [first.file, first.record && `row ${first.record}`, first.field, first.message]
		.filter(Boolean)
		.join(' · ');
}

export { districtConfig };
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
