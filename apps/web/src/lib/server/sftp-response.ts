import { error, json } from '@sveltejs/kit';
import { withSftp } from './sftp.js';
export async function sftpResponse(
	request: Request,
	url: URL,
	resolve: () => { username: string; password: string }
) {
	if (request.headers.get('origin') !== url.origin) error(403);
	try {
		const credentials = resolve();
		if (url.searchParams.has('login')) {
			await withSftp(credentials, () => Promise.resolve(true));
			return json(true);
		}
		return json(credentials.password, { headers: { 'Cache-Control': 'no-store' } });
	} catch {
		error(503, 'Check SFTP Server and retry setup.');
	}
}
