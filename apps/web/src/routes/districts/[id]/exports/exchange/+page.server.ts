import { error, fail, redirect } from '@sveltejs/kit';
import type { ExchangeProfile } from '@nicelion/oneroster-generator';
import { getRosterSnapshot } from '#lib/server/roster-snapshots.js';
import {
	exchangeProfiles,
	sourceRecords,
	inspectExchange
} from '#lib/server/exchange-inspection.js';
import { saveProjection } from '#lib/server/roster-exports.js';
import { parseExportRevision } from '#lib/server/export-revision.js';
import { RosterInputError } from '#lib/server/district-roster.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ params, url }) => {
	const revision = parseExportRevision(url.searchParams.get('revision'));
	if (!revision) error(404);
	const source = getRosterSnapshot(params.id, revision);
	if (!source) error(404);
	const saved = exchangeProfiles(params.id);
	const person = url.searchParams.get('person');
	const section = url.searchParams.get('section');
	const records = sourceRecords(source.dataset, person, section);
	if ((person || section) && !records.length) error(404);
	const current = saved.filter((item) => item.revision === revision);
	const left = current.find((item) => item.id === url.searchParams.get('left')) ?? current[0];
	const right =
		current.find((item) => item.id === url.searchParams.get('right') && item !== left) ??
		current.find((item) => item !== left);
	const comparison = [left, right]
		.filter((item) => item !== undefined)
		.map((item) => ({ ...item, records: inspectExchange(item.id, records) }));
	return { id: params.id, revision, saved, current, comparison, person, section, records };
};

function mapping(form: FormData, name: string) {
	const entries = new Map<string, string>();
	const input = form.get(name) ?? '';
	if (typeof input !== 'string') throw new RosterInputError('Enter mappings as text.');
	for (const line of input.split('\n')) {
		if (!line.trim()) continue;
		const split = line.indexOf('=');
		const key = line.slice(0, split).trim();
		const value = line.slice(split + 1).trim();
		if (split < 1 || !key || !value || entries.has(key))
			throw new RosterInputError(
				'Use one source=receiver mapping per line and enter each source once.'
			);
		entries.set(key, value);
	}
	return Object.fromEntries(entries);
}

export const actions: Actions = {
	default: async ({ params, request, url }) => {
		const revision = parseExportRevision(url.searchParams.get('revision'));
		if (!revision) error(404);
		const form = await request.formData();
		const rawName = form.get('name');
		const name = typeof rawName === 'string' ? rawName.trim() : '';
		const elementary = form.get('elementary');
		if (elementary !== 'both' && elementary !== 'homeroom' && elementary !== 'subjects')
			return fail(400, { error: 'Choose how to represent elementary classes.' });
		if (!name) return fail(400, { error: 'Enter a profile name.' });
		try {
			const profile: ExchangeProfile = {
				dates: form.has('dates'),
				specials: form.has('specials'),
				metadata: form.has('metadata'),
				periods: form.has('periods') ? mapping(form, 'labels') : false,
				roles: mapping(form, 'roles'),
				enrollmentRoles: mapping(form, 'enrollmentRoles'),
				elementary,
				courseOwner: form.has('district') ? 'district' : 'school',
				courseIdentity: form.has('persistent') ? 'persistent' : 'annual'
			};
			const exportId = saveProjection(params.id, revision, name, profile);
			url.searchParams.set('left', exportId);
			url.searchParams.delete('right');
		} catch (e) {
			if (e instanceof RosterInputError) return fail(400, { error: e.message });
			throw e;
		}
		redirect(303, url.pathname + url.search);
	}
};
