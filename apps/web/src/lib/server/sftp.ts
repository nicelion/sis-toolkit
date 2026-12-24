import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import ssh2, { type SFTPWrapper } from 'ssh2';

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

export function localPassword(reference: string, create = false) {
	if (!/^[a-z0-9-]+$/.test(reference)) throw new Error('Invalid credential reference.');
	const file = join(directory, 'password-' + reference);
	// Account deletion and reset do not authorize replacing an issued password.
	const issued = join(directory, 'issued-' + reference);
	if (!existsSync(file) && existsSync(issued))
		throw new Error('Restore the original credential file ' + file + ' before retrying.');
	if (create && !existsSync(file))
		writeFileSync(file, randomBytes(24).toString('base64url'), { mode: 0o600, flag: 'wx' });
	const password = readFileSync(file, 'utf8');
	if (!password) throw new Error('Empty credential file.');
	if (!existsSync(issued)) writeFileSync(issued, '', { mode: 0o600, flag: 'wx' });
	return password;
}

export async function management<T = unknown>(
	token: string,
	path: string,
	method = 'GET',
	body?: unknown
) {
	const response = await fetch(admin + '/api/v2/' + path, {
		method,
		headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
		body: JSON.stringify(body),
		redirect: 'error',
		signal: AbortSignal.timeout(5000)
	});
	if (method === 'GET' && response.status === 404) return undefined;
	if (!response.ok) throw new Error('SFTPGo management request failed (' + response.status + ').');
	if (method === 'GET') return response.json() as Promise<T>;
}

export async function withSftp<T>(
	credentials: { username: string; password: string },
	operation: (sftp: SFTPWrapper) => Promise<T>,
	external?: { host: string; port: number; fingerprint: string }
): Promise<T> {
	const key = external
		? undefined
		: readFileSync(join(directory, 'identity', 'id_ed25519.pub'), 'utf8').split(/\s+/)[1];
	const client = new ssh2.Client();
	try {
		const channel = await new Promise<SFTPWrapper>((resolve, reject) => {
			client
				.once('error', reject)
				.once('close', () => reject(new Error('SFTP connection closed.')))
				.once('ready', () => {
					client.sftp((error, sftp) => {
						if (error) reject(error);
						else resolve(sftp);
					});
				})
				.connect({
					host: external?.host ?? '127.0.0.1',
					port: external?.port ?? port,
					...credentials,
					readyTimeout: 5000,
					algorithms: { serverHostKey: ['ssh-ed25519'] },
					hostVerifier: (actual: Buffer) =>
						external
							? 'SHA256:' +
									createHash('sha256').update(actual).digest('base64').replace(/=+$/, '') ===
								external.fingerprint
							: actual.equals(Buffer.from(key!, 'base64'))
				});
		});
		// Once connected, ssh2 reports interrupted requests via their callbacks.
		// Transport closure must not override a completed or pending local publication.
		return await operation(channel);
	} finally {
		client.end();
	}
}

export function supportsDistrictInbox(id: string) {
	return /^[a-f0-9-]{36}$/.test(id);
}

export function districtInbox(id: string) {
	const username = 'district-' + id;
	if (!supportsDistrictInbox(id)) throw new Error('Invalid district identifier.');
	return {
		username,
		home_dir: '/srv/sftpgo/data/' + username,
		path: join(directory, 'data', username)
	};
}
