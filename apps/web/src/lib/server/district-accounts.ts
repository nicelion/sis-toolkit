import { provisionReceiver } from './receiver';
import { withDatabase } from './district-profiles';
import { directory, adminToken, localPassword, management } from './sftp';
import { mkdirSync, lstatSync } from 'node:fs';
import { join } from 'node:path';

export function districtAccounts() {
	return withDatabase((db) =>
		db
			.prepare(
				'SELECT id, name, ready FROM district_profiles JOIN district_accounts ON id=district_id ORDER BY name,id'
			)
			.all()
			.map((row) => ({
				id: String(row.id),
				name: String(row.name),
				username: 'district-' + String(row.id),
				ready: Boolean(row.ready)
			}))
	);
}

export function districtAccount(id: string) {
	return districtAccounts().find((account) => account.id === id);
}

export function districtCredentials(id: string, create = false) {
	const reference = withDatabase(
		(db) =>
			db.prepare('SELECT credential FROM district_accounts WHERE district_id=?').get(id)?.credential
	);
	if (!reference) throw new Error('District account unavailable.');
	return { username: 'district-' + id, password: localPassword(String(reference), create) };
}

export async function provisionDistrict(id: string) {
	const account = districtAccount(id);
	if (!account) return false;
	let ready = false;
	try {
		const token = await adminToken();
		const { username } = account;
		if (!/^district-[a-f0-9-]{36}$/.test(username)) throw new Error('Invalid district identifier.');
		const home_dir = '/srv/sftpgo/data/' + username;
		const description = 'SIS Toolkit district ' + id;
		const user = await management<{
			description: string;
			username: string;
			home_dir: string;
			filesystem: { provider: number };
			virtual_folders?: unknown[];
			status: number;
		}>(token, 'users/' + username);
		if (
			user &&
			(user.description !== description ||
				user.status !== 1 ||
				user.username !== username ||
				user.home_dir !== home_dir ||
				user.filesystem?.provider !== 0 ||
				user.virtual_folders?.length)
		)
			throw new Error('Unmanaged account.');
		const credentials = districtCredentials(id, !user);
		const path = join(directory, 'data', username);
		mkdirSync(path, { recursive: true, mode: 0o700 });
		if (!lstatSync(path).isDirectory()) throw new Error('Invalid inbox.');
		if (!user)
			await management(token, 'users', 'POST', {
				...credentials,
				status: 1,
				description,
				home_dir,
				filesystem: { provider: 0 },
				permissions: {
					'/': ['list', 'download', 'upload', 'overwrite', 'rename_files', 'delete_files']
				}
			});
		await provisionReceiver(token, readyInboxes, username);
		ready = true;
	} catch {
		// Local profile remains usable while SFTPGo is unavailable.
	}
	return withDatabase(
		(db) =>
			db.prepare('UPDATE district_accounts SET ready=? WHERE district_id=?').run(Number(ready), id)
				.changes === 1 && ready
	);
}

export function readyInboxes() {
	return districtAccounts()
		.filter((account) => account.ready)
		.map((account) => account.username);
}
