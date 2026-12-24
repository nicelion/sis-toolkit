import { error, json } from '@sveltejs/kit';
import { districtCredentials, provisionDistrict } from '#lib/server/district-accounts.js';
import { getDistrictProfile } from '#lib/server/district-profiles.js';
import {
	externalAccount,
	externalCredentials,
	externalConfigured,
	externalServer,
	saveSftpMode
} from '#lib/server/external-sftp.js';
import { withSftp } from '#lib/server/sftp.js';
import { sftpResponse } from '#lib/server/sftp-response.js';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, params, url }) => {
	if (request.headers.get('origin') !== url.origin) error(403);
	if (!getDistrictProfile(params.id)) error(404);
	if (url.searchParams.has('save')) {
		const form = await request.formData();
		const mode = form.get('mode');
		const username = form.get('username');
		const password = form.get('password');
		if (typeof mode !== 'string' || typeof username !== 'string' || typeof password !== 'string')
			error(400);
		try {
			saveSftpMode(params.id, mode, username.trim(), password);
		} catch {
			error(
				400,
				'Check the username, password and local credential storage. Each district needs a unique login.'
			);
		}
		if (mode === 'managed') await provisionDistrict(params.id);
		return json(true);
	}
	if (externalAccount(params.id)) {
		if (!url.searchParams.has('login')) error(403);
		if (!externalConfigured()) error(400, 'Configure the external SFTP server in .env.');
		try {
			await withSftp(externalCredentials(params.id), () => Promise.resolve(true), externalServer);
			return json(true);
		} catch {
			error(503, 'Check the external server, host fingerprint and saved credentials.');
		}
	}
	return sftpResponse(request, url, () => districtCredentials(params.id));
};
