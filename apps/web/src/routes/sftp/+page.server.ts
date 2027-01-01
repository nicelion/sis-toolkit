import { username } from '#lib/server/receiver.js';
import { admin, online, port } from '#lib/server/sftp.js';
import {
	districtAccounts,
	provisionDistrict,
	retryInboxCleanup
} from '#lib/server/district-accounts.js';
import type { Actions } from './$types';

export async function load() {
	const available = await online();
	if (available) await retryInboxCleanup();
	return { username, online: available, admin, port, accounts: districtAccounts() };
}

export const actions: Actions = {
	retry: async ({ request }) => {
		const id = (await request.formData()).get('district');
		if (typeof id === 'string') await provisionDistrict(id);
	}
};
