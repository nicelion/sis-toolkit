import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const directory = resolve(process.env.ONEROSTER_SFTP_DIR || '.data/sftp');
export const passwordFile = join(directory, 'admin-password');
export const port = Number(process.env.ONEROSTER_SFTP_PORT || 2022);
export const adminPort = Number(process.env.ONEROSTER_ADMIN_PORT || 8080);
export const admin = 'http://127.0.0.1:' + adminPort;

export async function adminToken(): Promise<string> {
	const password = readFileSync(passwordFile, 'utf8');
	const response = await fetch(admin + '/api/v2/token', {
		headers: { Authorization: 'Basic ' + Buffer.from('admin:' + password).toString('base64') },
		signal: AbortSignal.timeout(3000),
		redirect: 'error'
	});
	if (!response.ok) throw new Error('Check SFTPGo administrator credentials.');
	const { access_token } = (await response.json()) as { access_token?: string };
	if (!access_token) throw new Error('Missing SFTPGo administrator token.');
	return access_token;
}

export async function online() {
	try {
		const response = await fetch(admin + '/api/v2/status', {
			headers: { Authorization: 'Bearer ' + (await adminToken()) },
			signal: AbortSignal.timeout(3000),
			redirect: 'error'
		});
		if (!response.ok) return false;
		const status = (await response.json()) as { ssh?: { is_active: boolean } };
		return status.ssh?.is_active === true;
	} catch {
		return false;
	}
}
