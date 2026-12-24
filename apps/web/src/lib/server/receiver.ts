import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { districtInbox, directory, management, localPassword } from './sftp';

export const username = 'receiver';
const description = 'SIS Toolkit receiver';
const home_dir = '/srv/sftpgo/data/receiver';

export function receiverCredentials() {
	return { username, password: localPassword(username) };
}

// SFTPGo replaces the entire list of virtual folders. Serialize read-modify-write
// across both the running app and sftp:up without blocking roster transactions.
export async function withAccountLock<T>(operation: () => Promise<T>) {
	const lock = new DatabaseSync(join(directory, 'accounts.lock.sqlite'));
	try {
		const deadline = Date.now() + 10000;
		for (;;) {
			try {
				lock.exec('BEGIN IMMEDIATE');
				break;
			} catch (error) {
				if (
					!(error instanceof Error && 'errcode' in error && error.errcode === 5) ||
					Date.now() > deadline
				)
					throw error;
				await delay(50);
			}
		}
		return await operation();
	} finally {
		lock.close();
	}
}

interface Folder {
	name: string;
	mapped_path: string;
	description: string;
	filesystem: { provider: number };
}

export async function managedFolder(token: string, name: string) {
	const { username, home_dir: mapped_path } = districtInbox(name.slice('district-'.length));
	if (name !== username) throw new Error('Invalid inbox name.');
	const description = 'SIS Toolkit inbox ' + name;
	const folder = await management<Folder>(token, 'folders/' + name);
	if (
		folder &&
		(folder.name !== name ||
			folder.mapped_path !== mapped_path ||
			folder.description !== description ||
			folder.filesystem?.provider !== 0)
	)
		throw new Error('Unmanaged inbox folder.');
	return { folder, body: { name, mapped_path, description, filesystem: { provider: 0 } } };
}

interface Receiver {
	description: string;
	home_dir: string;
	username: string;
	filesystem: { provider: number };
	virtual_folders?: (Folder & { virtual_path: string })[];
	permissions: Record<string, string[]>;
	status: number;
}

export async function managedReceiver(token: string) {
	const user = await management<Receiver>(token, 'users/' + username);
	if (
		user &&
		(user.description !== description ||
			user.username !== username ||
			user.home_dir !== home_dir ||
			user.filesystem?.provider !== 0)
	)
		throw new Error('Unmanaged receiver account.');
	return user;
}

export async function provisionReceiver(token: string, existing: () => string[]) {
	return withAccountLock(() => mapInboxes(token, existing));
}

export async function mapInboxes(token: string, existing: () => string[], inbox?: string) {
	const user = await managedReceiver(token);
	const password = localPassword(username, !user);
	const folders = user?.virtual_folders ?? [];
	const names = new Set(folders.map((f) => f.name));
	const required = new Set(user ? [] : existing());
	if (inbox) required.add(inbox);
	for (const name of required) {
		const { folder, body } = await managedFolder(token, name);
		// A stale readiness flag is not proof of ownership. Only provisioning
		// may create a folder after validating the district and its home.
		if (!folder && name !== inbox) continue;
		if (!folder) await management(token, 'folders', 'POST', body);
		names.add(name);
	}
	const permissions = user?.permissions ?? {};
	if (
		user?.status === 1 &&
		Object.keys(permissions).length === 1 &&
		permissions['/']?.sort().join(',') === 'download,list' &&
		folders.length === names.size &&
		folders.every((f) => f.virtual_path === '/' + f.name)
	)
		return;
	const body = {
		username,
		status: 1,
		home_dir,
		description,
		filesystem: { provider: 0 },
		permissions: { '/': ['list', 'download'] },
		virtual_folders: [...names].map((name) => ({
			name,
			virtual_path: '/' + name,
			quota_files: 0,
			quota_size: 0
		}))
	};
	if (user) await management(token, 'users/' + username, 'PUT', body);
	else await management(token, 'users', 'POST', { ...body, password });
}
