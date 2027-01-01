import {
	externalAccount,
	externalConfigured,
	externalDefault,
	externalServer,
	forgetExternalPassword
} from '#lib/server/external-sftp.js';
import { port } from '#lib/server/sftp.js';
import {
	districtAccount,
	provisionDistrict,
	retryInboxCleanup
} from '#lib/server/district-accounts.js';
import { randomUUID } from 'node:crypto';
import { error, fail, redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { blankSchool, defaultCalendar } from '#lib/district-profile.js';
import { readDistrictProfileForm, toFormValues } from '#lib/server/district-profile-form.js';
import {
	createDistrictProfile,
	deleteDistrictProfile,
	getDistrictProfile,
	listDistrictProfiles,
	updateDistrictProfile
} from '#lib/server/district-profiles.js';
import { browseRoster } from '#lib/server/roster-browser.js';
import { getRosterSnapshot, listRosterRevisions } from '#lib/server/roster-snapshots.js';
import { parseExportRevision } from '#lib/server/export-revision.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ params, url }) => {
	if (params.id === 'new') {
		return {
			isNew: true,
			externalDefault,
			values: {
				name: '',
				seed: '42',
				familyMode: 'realistic' as const,
				sourcedId: '',
				schools: [blankSchool()],
				calendar: defaultCalendar,
				idPrefixes: {},
				emailTemplates: {}
			}
		};
	}

	const profile = getDistrictProfile(params.id);
	if (!profile) error(404, 'District profile not found.');
	if (!url.searchParams.has('settings')) {
		const requested = url.searchParams.get('revision');
		const revision = parseExportRevision(requested);
		if (requested !== null && !revision) error(404, 'Roster revision not found.');
		const source = getRosterSnapshot(params.id, revision);
		if (revision && !source) error(404, 'Roster revision not found.');
		return {
			dashboard: {
				id: params.id,
				name: profile.name,
				districts: listDistrictProfiles(),
				revisions: listRosterRevisions(params.id).map(({ revision, scenario }) => ({
					revision,
					date: scenario?.effectiveDate
				})),
				revision: source?.revision,
				browser:
					source &&
					browseRoster(
						source.dataset,
						url.searchParams,
						source.snapshot.effectiveDate,
						source.snapshot
					)
			}
		};
	}
	const external = externalAccount(params.id);
	return {
		port,
		external: external && {
			username: external.username,
			previouslyManaged: !!external.previouslyManaged
		},
		server: {
			host: externalServer.host,
			port: externalServer.port,
			path: externalServer.path,
			configured: externalConfigured()
		},
		account: districtAccount(params.id),
		isNew: false,
		values: toFormValues(profile)
	};
};

export const actions: Actions = {
	save: async ({ params, request }) => {
		const formData = await request.formData();
		const isNew = params.id === 'new';
		const external = isNew
			? (formData.get('sftpMode') ?? (externalDefault ? 'external' : 'managed')) === 'external'
			: !!externalAccount(params.id);
		const saved = isNew ? undefined : getDistrictProfile(params.id);
		if (!isNew && !saved) error(404, 'District profile not found.');
		const result = readDistrictProfileForm(formData, saved?.schools, saved?.courseCatalog, saved);
		if (!result.profile) return fail(400, { values: result.values, error: result.error, external });

		const profile = {
			...result.profile,
			schools: result.profile.schools.map((school) => ({
				...school,
				id: school.id ?? randomUUID()
			}))
		};
		const id = isNew ? createDistrictProfile(profile, external) : params.id;
		if (!isNew && !updateDistrictProfile(id, profile)) {
			error(404, 'District profile not found.');
		}

		if (!external) await provisionDistrict(id);
		const school = profile.schools[result.editSchoolIndex];
		if (school)
			redirect(303, resolve('/districts/[id]/schools/[schoolId]', { id, schoolId: school.id }));
		redirect(303, resolve('/'));
	},
	delete: async ({ params, request }) => {
		if (params.id === 'new') error(404, 'District profile not found.');
		const formData = await request.formData();
		if (formData.get('confirmDistrict') !== params.id) {
			error(400, 'Confirm district deletion before continuing.');
		}
		const external = externalAccount(params.id);
		deleteDistrictProfile(params.id);
		forgetExternalPassword(external?.credential);
		if (!external || external.previouslyManaged) await retryInboxCleanup();
		redirect(303, resolve('/'));
	}
};
