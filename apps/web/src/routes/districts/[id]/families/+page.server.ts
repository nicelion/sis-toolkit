import { error } from '@sveltejs/kit';
import { getDistrictProfile } from '#lib/server/district-profiles.js';
import { getRosterSnapshot } from '#lib/server/roster-snapshots.js';
import { browseFamilies } from '#lib/server/family-browser.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ params, url }) => {
	const profile = getDistrictProfile(params.id);
	if (!profile) error(404, 'District profile not found.');
	const requested = url.searchParams.get('revision');
	const source = getRosterSnapshot(params.id, requested === null ? undefined : Number(requested));
	if (requested !== null && !source) error(404, 'Roster revision not found.');
	return {
		id: params.id,
		name: profile.name,
		revision: source?.revision,
		browser: source?.snapshot.families?.length
			? browseFamilies(
					source.snapshot.families,
					source.dataset,
					url.searchParams,
					source.snapshot.effectiveDate
				)
			: undefined
	};
};
