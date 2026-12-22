import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import {
	adminToken,
	admin,
	adminPort,
	directory,
	online,
	passwordFile,
	port
} from '../src/lib/server/sftp.ts';

const up = process.argv[2] === 'up';
if (up) {
	for (const name of ['', 'identity', 'database', 'data']) {
		mkdirSync(join(directory, name), { recursive: true, mode: 0o700 });
	}
	if (!existsSync(passwordFile)) {
		writeFileSync(passwordFile, randomBytes(24).toString('base64url'), { flag: 'wx', mode: 0o600 });
	}
}

const project = 'oneroster-' + createHash('sha256').update(directory).digest('hex').slice(0, 12);
execFileSync(
	'docker',
	['compose', '-f', 'compose.yaml', '-p', project, ...(up ? ['up', '-d'] : ['down'])],
	{
		stdio: 'inherit',
		env: {
			...process.env,
			ONEROSTER_SFTP_DIR: directory,
			ONEROSTER_SFTP_PORT: String(port),
			ONEROSTER_ADMIN_PORT: String(adminPort),
			LOCAL_UID: String(process.getuid!()),
			LOCAL_GID: String(process.getgid!()),
			ADMIN_PASSWORD: up ? readFileSync(passwordFile, 'utf8') : ''
		}
	}
);

if (up) {
	const deadline = Date.now() + 30000;
	while (!(await online())) {
		if (Date.now() > deadline)
			throw new Error(
				'Check Docker logs for ' + project + ' and administrator credentials in ' + passwordFile
			);
		await delay(500);
	}
	console.log('SFTPGo admin at ' + admin + '/web/admin (admin, password in ' + passwordFile + ')');
}
if (up) {
	const { provisionReceiver } = await import('../src/lib/server/receiver.ts');
	const { districtAccounts, provisionDistrict, readyInboxes, retryInboxCleanup } =
		await import('../src/lib/server/district-accounts.ts');
	await retryInboxCleanup();
	await provisionReceiver(await adminToken(), readyInboxes);
	for (const { id } of districtAccounts()) {
		if (!(await provisionDistrict(id)))
			console.warn(
				'Pending SFTP setup for district ' +
					id +
					'. Check inbox ownership and restore any missing password file before retrying from SFTP Server.'
			);
	}
}
