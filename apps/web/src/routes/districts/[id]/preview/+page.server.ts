import { error, redirect, fail } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { getDistrictProfile, updateDistrictProfile } from '#lib/server/district-profiles.js';
import { districtConfig } from '#lib/district-profile.js';
import { getBaselineCounts } from '#lib/server/roster-exports.js';
import { previewGeneration, rerollPlan } from '@nicelion/oneroster-generator';
import type { PageServerLoad, Actions } from './$types';

function draft(id: string) {
	const profile = getDistrictProfile(id);
	if (!profile) error(404, 'District profile not found.');
	if (getBaselineCounts(id)) redirect(303, resolve('/districts/[id]', { id }));
	return profile;
}

export const load: PageServerLoad = ({ params: { id } }) => {
	const profile = draft(id);
	const config = districtConfig(profile);
	const schools = profile.schools
		.map(({ setup, id, settingsId }, i) => ({
			courseIds: config.schools?.[i].courses
				?.map((c) => c.settingsId)
				.sort((a, b) => (a ?? 0) - (b ?? 0)),
			course: setup?.mode === 'course',
			id,
			settingsId
		}))
		.sort((a, b) => (a.settingsId ?? 0) - (b.settingsId ?? 0));
	return {
		id,
		name: profile.name,
		schools,
		visits: profile.visitingStudents?.map((v) => v.hostSchoolSettingsId),
		result: previewGeneration(config)
	};
};

export const actions = {
	default: async ({ request, params: { id } }) => {
		const fields = await request.formData();
		const profile = draft(id);
		const current = previewGeneration(districtConfig(profile));
		if (!current.valid || current.data.revisionId !== fields.get('revision'))
			return fail(409, {
				error: 'District settings changed. Refresh the preview before rerolling.'
			});
		const unlock = fields.get('unlock');
		if (typeof unlock === 'string') {
			const [idValue, index] = unlock.split('/').map(Number);
			const school = profile.schools.find((s, i) => (s.settingsId ?? i) === idValue);
			const locks = school?.planning?.placementLocks;
			if (!locks?.some((l) => l.index === index))
				return fail(400, { error: 'Select a locked student.' });
			locks.splice(
				locks.findIndex((l) => l.index === index),
				1
			);
			const result = previewGeneration(districtConfig(profile));
			if (!result.valid)
				return fail(400, { error: result.diagnostics.map((d) => d.message).join(' ') });
			if (!updateDistrictProfile(id, profile)) error(404, 'District profile not found.');
			return { message: 'Schedule unlocked.' };
		}
		const kind = fields.get('kind');
		if (kind !== 'names' && kind !== 'placements' && kind !== 'staffing')
			return fail(400, { error: 'Select a reroll.' });
		const lockStudents = fields.getAll('locks').map((token) => {
			const [schoolSettingsId, index] = (typeof token === 'string' ? token : '')
				.split('/')
				.map(Number);
			return { schoolSettingsId, index };
		});
		const seed = current.data.config.seeds?.[kind] ?? profile.seed;
		const next = rerollPlan(current.data, {
			[kind]: seed === Number.MAX_SAFE_INTEGER ? 0 : seed + 1,
			lockStudents
		});
		if (!next.valid) return fail(400, { error: next.diagnostics.map((d) => d.message).join(' ') });
		profile.seeds = next.data.config.seeds;
		profile.schools.forEach((school, i) => {
			const locks = next.data.config.schools?.find(
				(s) => s.settingsId === (school.settingsId ?? i)
			)?.placementLocks;
			if (locks) school.planning = { ...school.planning, placementLocks: locks };
		});
		const saved = previewGeneration(districtConfig(profile));
		if (!saved.valid || saved.data.revisionId !== next.data.revisionId)
			return fail(409, { error: 'This reroll cannot be reproduced from the district settings.' });
		if (!updateDistrictProfile(id, profile)) error(404, 'District profile not found.');
		return { message: 'Saved ' + kind + ' reroll and selected locks.' };
	}
} satisfies Actions;
