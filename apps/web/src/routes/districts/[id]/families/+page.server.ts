import type { RosterOperation } from '#lib/roster-scenario.js';
import { resolve } from '$app/paths';
import { RosterInputError } from '#lib/server/district-roster.js';
import { previewRosterScenario, saveRosterScenario } from '#lib/server/roster-scenarios.js';
import { error, fail, redirect } from '@sveltejs/kit';
import { getDistrictProfile } from '#lib/server/district-profiles.js';
import { getRosterSnapshot, listRosterRevisions } from '#lib/server/roster-snapshots.js';
import { browseFamilies } from '#lib/server/family-browser.js';
import type { PageServerLoad, Actions } from './$types';

export const load: PageServerLoad = ({ params, url }) => {
	const profile = getDistrictProfile(params.id);
	if (!profile) error(404, 'District profile not found.');
	const requested = url.searchParams.get('revision');
	const source = getRosterSnapshot(params.id, requested === null ? undefined : Number(requested));
	if (requested !== null && !source) error(404, 'Roster revision not found.');
	return {
		id: params.id,
		name: profile.name,
		revisions: listRosterRevisions(params.id).map(({ revision, scenario }) => ({
			revision,
			date: scenario?.effectiveDate
		})),
		schools:
			source?.snapshot.settings.families?.mode === 'realistic'
				? source.snapshot.settings.schools.flatMap((school) =>
						school.grades.map((grade) => ({ schoolId: school.sourcedId, name: school.name, grade }))
					)
				: [],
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

export const actions: Actions = {
	default: async ({ params, url, request }) => {
		const fields = await request.formData();
		const read = (key: string) => {
			const value = fields.get(key);
			return typeof value === 'string' ? value : '';
		};
		const familyId = url.searchParams.get('family');
		if (!familyId) error(400, 'Select a family.');
		try {
			if (read('token')) {
				const revision = saveRosterScenario(params.id, read('token'));
				url.searchParams.set('revision', String(revision));
				redirect(303, resolve(`/districts/[id]/families?${url.searchParams}`, params));
			}

			const studentId = read('studentId'),
				adultId = read('adultId'),
				relationship = read('relationship');
			let operation: RosterOperation;
			if (read('action') === 'arrival') {
				const [grade, ...school] = read('placement').split(':');
				operation = {
					kind: 'arrival',
					group: 'student',
					schoolId: school.join(':'),
					grade,
					count: 1,
					classIds: [],
					familyId
				};
			} else {
				operation =
					relationship === 'remove'
						? { kind: 'remove-family-link', studentId, adultId }
						: {
								kind: 'set-family-link',
								studentId,
								adultId,
								relationship,
								guardian: fields.has('guardian')
							};
			}

			const preview = previewRosterScenario(
				params.id,
				{ effectiveDate: read('effectiveDate'), operations: [operation] },
				new Date().toISOString()
			);
			if (preview.sourceRevision !== Number(read('revision')))
				return fail(409, { error: 'Open the latest revision to preview a change.' });
			const updated = preview.snapshot.families?.find((family) => family.id === familyId);
			if (
				!updated ||
				(operation.kind !== 'arrival' &&
					(!updated.studentIds.includes(studentId) || !updated.adultIds.includes(adultId)))
			)
				return fail(400, { error: 'Select members of this family.' });
			const pair =
				operation.kind === 'arrival'
					? undefined
					: {
							studentId,
							adultId,
							after: updated.relationships.find(
								(link) => link.studentId === studentId && link.adultId === adultId
							)
						};
			return {
				preview: {
					pair,
					token: preview.token,
					changes: preview.changes,
					effectiveDate: preview.effectiveDate
				}
			};
		} catch (cause) {
			if (cause instanceof RosterInputError) return fail(400, { error: cause.message });
			throw cause;
		}
	}
};
