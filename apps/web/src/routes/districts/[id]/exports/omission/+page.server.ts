import { error, fail, redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { getDistrictProfile } from '#lib/server/district-profiles.js';
import { RosterInputError } from '#lib/server/district-roster.js';
import { parseExportRevision } from '#lib/server/export-revision.js';
import {
	getBulkOmissionUsers,
	previewBulkOmission,
	saveBulkOmission
} from '#lib/server/roster-exports.js';
import { listRosterRevisions } from '#lib/server/roster-snapshots.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ params, url }) => {
	const district = getDistrictProfile(params.id);
	if (!district) error(404, 'District profile not found.');
	const revisions = listRosterRevisions(params.id);
	const requested = url.searchParams.get('revision');
	const revision = requested === null ? revisions[0]?.revision : parseExportRevision(requested);
	if (!revision || !revisions.some((item) => item.revision === revision)) {
		error(404, 'Choose a saved roster revision.');
	}
	const users = getBulkOmissionUsers(params.id, revision);
	const userId = url.searchParams.get('user') ?? '';
	const selected = users.some(({ sourcedId }) => sourcedId === userId);
	return {
		id: params.id,
		districtName: district.name,
		revision,
		users,
		userId: selected ? userId : '',
		selectionError: userId !== '' && !selected,
		preview: selected ? previewBulkOmission(params.id, revision, userId) : undefined
	};
};

export const actions: Actions = {
	default: async ({ params, request }) => {
		if (!getDistrictProfile(params.id)) error(404, 'District profile not found.');
		const form = await request.formData();
		const revision = parseExportRevision(form.get('revision'));
		const userId = form.get('user');
		if (!revision || typeof userId !== 'string' || !userId)
			return fail(400, { error: 'Choose a saved roster revision and a published user.' });

		let exportId: string;
		try {
			exportId = saveBulkOmission(params.id, revision, userId);
		} catch (cause) {
			if (cause instanceof RosterInputError) return fail(400, { error: cause.message });
			throw cause;
		}
		redirect(303, resolve('/districts/[id]/exports/[exportId]', { id: params.id, exportId }));
	}
};
