import { managedFolder, managedReceiver, mapInboxes, withAccountLock } from './receiver';
import { withDatabase } from './district-profiles';
import {
	supportsDistrictInbox,
	districtInbox,
	directory,
	adminToken,
	localPassword,
	management
} from './sftp';
import { mkdirSync, lstatSync, rmSync } from 'node:fs';
import { join } from 'node:path';

export function districtAccounts(includeInactive = false) {
	return withDatabase((db) =>
		db
			.prepare(
				`SELECT id, name, ready FROM district_profiles JOIN district_accounts ON id=district_id
				 WHERE NOT EXISTS (SELECT 1 FROM external_sftp e WHERE e.district_id=id AND (?=0 OR previously_managed=0))
				 ORDER BY name,id`
			)
			.all(Number(includeInactive))
			// Legacy profiles can have non-UUID keys and never had managed inboxes.
			.filter((row) => supportsDistrictInbox(String(row.id)))
			.map((row) => ({
				id: String(row.id),
				name: String(row.name),
				username: districtInbox(String(row.id)).username,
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
	return {
		username: districtInbox(id).username,
		password: localPassword(String(reference), create)
	};
}

async function managedDistrict(token: string, id: string) {
	const { username, home_dir } = districtInbox(id);
	const description = 'SIS Toolkit district ' + id;
	const user = await management<{
		description: string;
		username: string;
		home_dir: string;
		filesystem: { provider: number };
		virtual_folders?: unknown[];
		status: number;
		max_sessions?: number;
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

function inboxPath(id: string) {
	const { path } = districtInbox(id);
	for (const entry of [directory, join(directory, 'data'), path]) {
		const stat = lstatSync(entry, { throwIfNoEntry: false });
		if (stat && !stat.isDirectory()) throw new Error('Invalid inbox.');
	}
	return path;
}

// Call under the account lock. Validate all ownership markers before any deletion.
export async function checkInbox(token: string, id: string) {
	const district = await managedDistrict(token, id);
	const { username, user } = district;
	const { folder } = await managedFolder(token, username);
	const receiver = await managedReceiver(token);
	const path = inboxPath(id);
	if (!user && !folder && lstatSync(path, { throwIfNoEntry: false }))
		throw new Error('Unmanaged inbox directory.');
	return { ...district, folder, receiver, path };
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
	rmSync(inboxPath(id), { recursive: true, force: true });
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
					if (supportsDistrictInbox(id)) {
						await removeInbox(token, id);
						for (const prefix of ['password-', 'issued-'])
							rmSync(join(directory, prefix + credential), { force: true });
					}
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
	if (!districtAccount(id)) return false;
	try {
		const token = await adminToken();
		return await withAccountLock(async () => {
			if (!districtAccount(id)) return false;
			const { username, description, home_dir, user, path, folder } = await checkInbox(token, id);
			if (user && user.status !== 1) throw new Error('Disabled account.');
			const credentials = districtCredentials(id, !user && !folder);
			if (!user)
				await management(token, 'users', 'POST', {
					...credentials,
					max_sessions: 1,
					status: 1,
					description,
					home_dir,
					filesystem: { provider: 0 },
					permissions: {
						'/': ['list', 'download', 'upload', 'overwrite', 'rename_files', 'delete_files']
					}
				});
			else if (user.max_sessions !== 1)
				await management(token, 'users/' + username, 'PUT', { ...user, max_sessions: 1 });
			// Persist the managed user before creating its directory. An interrupted
			// setup can then be recovered or removed using that ownership marker.
			mkdirSync(path, { recursive: true, mode: 0o700 });
			if (!lstatSync(path).isDirectory()) throw new Error('Invalid inbox.');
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
