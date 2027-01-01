import { receiverCredentials } from '#lib/server/receiver.js';
import { sftpResponse } from '#lib/server/sftp-response.js';
import type { RequestHandler } from './$types';
export const POST: RequestHandler = async ({ request, url }) =>
	sftpResponse(request, url, receiverCredentials);
