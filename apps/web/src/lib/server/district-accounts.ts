import { managedFolder, managedReceiver, mapInboxes, withAccountLock } from './receiver';
import { withDatabase } from './district-profiles';
import { directory, adminToken, localPassword, management } from './sftp';
import { mkdirSync, lstatSync, rmSync } from 'node:fs';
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

async function managedDistrict(token: string, id: string) {
	const username = 'district-' + id;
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
			user.username !== username ||
			user.home_dir !== home_dir ||
			user.filesystem?.provider !== 0 ||
			user.virtual_folders?.length)
	)
		throw new Error('Unmanaged account.');
	return { username, description, home_dir, user };
}

function inboxPath(username: string) {
	const path = join(directory, 'data', username);
	for (const entry of [directory, join(directory, 'data'), path]) {
		const stat = lstatSync(entry, { throwIfNoEntry: false });
		if (stat && !stat.isDirectory()) throw new Error('Invalid inbox.');
	}
	return path;
}

// Call under the account lock. Validate all ownership markers before any deletion.
export async function checkInbox(token: string, id: string) {
	const { username, user } = await managedDistrict(token, id);
	const { folder } = await managedFolder(token, username);
	const receiver = await managedReceiver(token);
	const path = inboxPath(username);
	if (!user && !folder && lstatSync(path, { throwIfNoEntry: false }))
		throw new Error('Unmanaged inbox directory.');
	return { username, user, folder, receiver, path };
}

export async function removeInbox(token: string, id: string) {
	const { username, user, folder, receiver } = await checkInbox(token, id);
	const folders = receiver?.virtual_folders ?? [];
	if (receiver && folders.some((f) => f.name === username)) {
		await management(token, 'users/receiver?disconnect=1', 'PUT', {
			...receiver,
			virtual_folders: folders.filter((f) => f.name !== username)
		});
	}
	// Keep an ownership marker until file removal succeeds, even across a crash.
	if (user && user.status !== 0)
		await management(token, 'users/' + username + '?disconnect=1', 'PUT', { ...user, status: 0 });
	rmSync(inboxPath(username), { recursive: true, force: true });
	if (user) await management(token, 'users/' + username, 'DELETE');
	if (folder) await management(token, 'folders/' + username, 'DELETE');
}

export async function retryInboxCleanup() {
	const pending = withDatabase((db) =>
		db.prepare('SELECT 1 FROM pending_inbox_cleanup LIMIT 1').get()
	);
	if (!pending) return;
	try {
		const token = await adminToken();
		await withAccountLock(async () => {
			const jobs = withDatabase((db) =>
				db.prepare('SELECT district_id, credential FROM pending_inbox_cleanup').all()
			);
			for (const row of jobs) {
				const id = String(row.district_id);
				try {
					const credential = String(row.credential);
					if (!/^[a-f0-9]{32}$/.test(credential) || districtAccount(id))
						throw new Error('Invalid pending cleanup.');
					await removeInbox(token, id);
					rmSync(join(directory, 'password-' + credential), { force: true });
					withDatabase((db) =>
						db.prepare('DELETE FROM pending_inbox_cleanup WHERE district_id=?').run(id)
					);
				} catch {
					console.warn(
						'SFTP cleanup still pending for district ' + id + '. Check account and inbox ownership.'
					);
				}
			}
		});
	} catch {
		// The deletion has committed. Retry on the next connection.
	}
}

export async function provisionDistrict(id: string) {
	try {
		const token = await adminToken();
		return await withAccountLock(async () => {
			if (!districtAccount(id)) return false;
			const { username, description, home_dir, user } = await managedDistrict(token, id);
			if (user && user.status !== 1) throw new Error('Disabled account.');
			const credentials = districtCredentials(id, !user);
			const path = inboxPath(username);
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
			await mapInboxes(token, readyInboxes, username);
			return setReady(id, true);
		});
	} catch {
		return setReady(id, false);
	}
}

function setReady(id: string, ready: boolean) {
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
