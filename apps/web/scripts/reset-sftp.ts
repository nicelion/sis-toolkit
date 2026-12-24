import { createInterface } from 'node:readline';

import { adminToken, management, online } from '../src/lib/server/sftp';
import {
	districtAccounts,
	districtCredentials,
	checkInbox,
	removeInbox,
	provisionDistrict
} from '../src/lib/server/district-accounts';
import {
	managedReceiver,
	receiverCredentials,
	withAccountLock,
	mapInboxes
} from '../src/lib/server/receiver';

const input = createInterface({ input: process.stdin });
console.log('Permanently delete all files in managed district inboxes and recreate SFTP accounts?');
console.log('Type RESET and press Enter to continue. Any other input cancels.');
const { value } = await input[Symbol.asyncIterator]().next();
input.close();
if (value !== 'RESET') {
	console.log('Cancelled. No changes made.');
} else {
	if (!(await online())) throw new Error('SFTPGo unavailable. Run pnpm sftp:up before reset.');
	const token = await adminToken();
	const accounts = await withAccountLock(async () => {
		const accounts = districtAccounts();
		const receiver = await managedReceiver(token);
		const known = new Set(districtAccounts(true).map((account) => account.username));
		if (receiver?.virtual_folders?.some((folder) => !known.has(folder.name)))
			throw new Error('Receiver has unknown mappings. Check SFTPGo Admin before resetting.');
		// Check ownership and retained credentials before removing anything.
		receiverCredentials();
		for (const { id, ready } of accounts) {
			const { user, folder } = await checkInbox(token, id);
			if (user || folder || ready) districtCredentials(id);
		}
		if (receiver) await management(token, 'users/receiver', 'DELETE');
		for (const { id } of accounts) await removeInbox(token, id);
		// Retain mappings for dormant local accounts when a district switches to external delivery.
		const active = new Set(accounts.map((account) => account.username));
		await mapInboxes(token, () =>
			(receiver?.virtual_folders ?? []).map((f) => f.name).filter((name) => !active.has(name))
		);
		return accounts;
	});
	for (const { id } of accounts) {
		if (!(await provisionDistrict(id)))
			throw new Error('Failed to recreate district ' + id + '. Run pnpm sftp:up to retry setup.');
	}
	console.log('Reset complete. No exports sent.');
}
