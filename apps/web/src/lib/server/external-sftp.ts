import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { withDatabase } from './district-profiles';
import { directory, supportsDistrictInbox } from './sftp';

export const externalDefault = process.env.ONEROSTER_SFTP_MODE === 'external';
export const externalServer = {
	host: process.env.ONEROSTER_EXTERNAL_SFTP_HOST?.trim() || '127.0.0.1',
	port: Number(process.env.ONEROSTER_EXTERNAL_SFTP_PORT || 2222),
	path: process.env.ONEROSTER_EXTERNAL_SFTP_PATH || '/',
	fingerprint: process.env.ONEROSTER_EXTERNAL_SFTP_FINGERPRINT?.trim() || ''
};

export function externalConfigured() {
	const { port, path, fingerprint } = externalServer;
	return (
		Number.isInteger(port) &&
		port > 0 &&
		port <= 65535 &&
		path.startsWith('/') &&
		!path.includes('\0') &&
		!path.split('/').includes('..') &&
		/^SHA256:[A-Za-z0-9+/]{43}$/.test(fingerprint)
	);
}

export function externalAccount(id: string) {
	return withDatabase(
		(db) =>
			db
				.prepare(
					'SELECT username, credential, previously_managed AS previouslyManaged FROM external_sftp WHERE district_id=?'
				)
				.get(id) as
				| { username: string | null; credential: string | null; previouslyManaged: number }
				| undefined
	);
}

function secretPath(reference: string) {
	if (!/^[a-f0-9-]{36}$/.test(reference)) throw new Error('Invalid credential reference.');
	return join(directory, 'external-' + reference);
}

export function externalCredentials(id: string) {
	const account = externalAccount(id);
	if (!account?.username || !account.credential)
		throw new Error('Enter external credentials in District settings.');
	return {
		username: account.username,
		password: readFileSync(secretPath(account.credential), 'utf8')
	};
}

export function forgetExternalPassword(reference?: string | null) {
	if (reference) rmSync(secretPath(reference), { force: true });
}

export function saveSftpMode(id: string, mode: string, username: string, password: string) {
	if (!supportsDistrictInbox(id)) throw new Error('Invalid district.');
	const previous = externalAccount(id);
	if (mode === 'managed') {
		withDatabase((db) => db.prepare('DELETE FROM external_sftp WHERE district_id=?').run(id));
		forgetExternalPassword(previous?.credential);
		return;
	}
	if (
		mode !== 'external' ||
		!username ||
		(!password && (previous?.username !== username || !previous.credential))
	)
		throw new Error('Provide the username and password from the external application.');
	const credential = password ? randomUUID() : previous!.credential;
	if (password) {
		mkdirSync(directory, { recursive: true, mode: 0o700 });
		writeFileSync(secretPath(credential!), password, { flag: 'wx', mode: 0o600 });
	}
	try {
		withDatabase((db) =>
			db
				.prepare(
					`INSERT INTO external_sftp(district_id,username,credential,previously_managed)
			VALUES (?,?,?,1) ON CONFLICT(district_id) DO UPDATE SET username=excluded.username,credential=excluded.credential`
				)
				.run(id, username, credential)
		);
	} catch {
		if (password) forgetExternalPassword(credential);
		throw new Error('Unable to save. Check that the username is not assigned to another district.');
	}
	if (password) forgetExternalPassword(previous?.credential);
}
