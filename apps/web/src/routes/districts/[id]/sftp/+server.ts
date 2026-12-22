import { error, json } from '@sveltejs/kit';
import { districtCredentials } from '#lib/server/district-accounts.js';
import { withSftp } from '#lib/server/sftp.js';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, params, url }) => {
	if (request.headers.get('origin') !== url.origin) error(403);
	try {
		const credentials = districtCredentials(params.id);
		if (url.searchParams.has('login')) {
			await withSftp(credentials, () => Promise.resolve(true));
			return json(true);
		}
		return json(credentials.password, { headers: { 'Cache-Control': 'no-store' } });
	} catch {
		error(503, 'Check SFTP Server and retry setup.');
	}
};
