import { deliveryAttempts, deliveryDestination } from '#lib/server/send-export.js';
import { generate, generationTiming } from '#lib/server/generation.js';
import { error, fail, redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { isExportFile, type ExportFile } from '#lib/export-selection.js';
import { getDistrictProfile } from '#lib/server/district-profiles.js';
import { RosterInputError } from '#lib/server/district-roster.js';
import { parseExportRevision } from '#lib/server/export-revision.js';
import {
	getBaselineCounts,
	listExports,
	saveBulkExport,
	saveDeltaExport
} from '#lib/server/roster-exports.js';
import { getRosterSnapshot, listRosterRevisions } from '#lib/server/roster-snapshots.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ params, url }) => {
	const district = getDistrictProfile(params.id);
	if (!district) error(404, 'District profile not found.');
	const requested = url.searchParams.get('revision');
	const revision = parseExportRevision(requested);
	if (requested !== null && revision === undefined) error(404, 'Roster revision not found.');
	const source = getRosterSnapshot(params.id, revision);
	if (revision !== undefined && !source) error(404, 'Roster revision not found.');
	return {
		id: params.id,
		districtName: district.name,
		timing: source?.revision === 1 ? generationTiming(params.id) : undefined,
		counts: source?.counts,
		revision: source?.revision,
		revisions: listRosterRevisions(params.id),
		destination: deliveryDestination(params.id),
		attempts: Object.groupBy(deliveryAttempts(params.id), (attempt) => attempt.exportId),
		exports: listExports(params.id)
	};
};

function createExport(id: string, form: FormData, mode?: ExportFile[] | 'delta') {
	if (!getDistrictProfile(id)) error(404, 'District profile not found.');
	const requested = form.get('revision');
	const revision = parseExportRevision(requested);
	if (requested !== null && revision === undefined)
		return fail(400, { error: 'Choose a saved roster revision.' });
	let exportId: string;
	try {
		if (mode === 'delta') {
			const previous = parseExportRevision(form.get('previousRevision'));
			if (!revision || !previous || previous >= revision)
				return fail(400, { error: 'Choose an earlier receiver revision.' });
			exportId = saveDeltaExport(id, previous, revision);
		} else exportId = saveBulkExport(id, mode, revision);
	} catch (cause) {
		if (cause instanceof RosterInputError) return fail(400, { error: cause.message });
		throw cause;
	}
	redirect(303, resolve('/districts/[id]/exports/[exportId]', { id, exportId }));
}

export const actions: Actions = {
	generate: async ({ params, request, url }) => {
		const form = await request.formData();
		const profile = getDistrictProfile(params.id);
		if (!profile) error(404, 'District profile not found.');
		if (getBaselineCounts(params.id)) return fail(409, { error: 'A baseline already exists.' });
		try {
			const job = form.get('job');
			if (job !== null && typeof job !== 'string') error(400);
			await generate(params.id, params.id + '/' + job, profile, url.searchParams.get('review'));
		} catch (cause) {
			if (cause instanceof RosterInputError) return fail(400, { error: cause.message });
			throw cause;
		}
		redirect(303, resolve('/districts/[id]/exports', params));
	},
	export: async ({ params, request }) => createExport(params.id, await request.formData()),
	delta: async ({ params, request }) => createExport(params.id, await request.formData(), 'delta'),
	custom: async ({ params, request }) => {
		const form = await request.formData();
		const files = form.getAll('file');
		if (!files.every(isExportFile))
			return fail(400, { error: 'Choose from the available roster files.' });
		return createExport(params.id, form, files);
	}
};
