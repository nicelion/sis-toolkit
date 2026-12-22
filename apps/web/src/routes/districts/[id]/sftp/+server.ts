import { districtCredentials } from '#lib/server/district-accounts.js';
import { sftpResponse } from '#lib/server/sftp-response.js';
import type { RequestHandler } from './$types';
export const POST: RequestHandler = async ({ request, params, url }) =>
	sftpResponse(request, url, () => districtCredentials(params.id));
