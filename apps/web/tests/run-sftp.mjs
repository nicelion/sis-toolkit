import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, mkdirSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

async function port() {
	const server = createServer();
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	const port = server.address().port;
	server.close();
	return String(port);
}

const directory = mkdtempSync(join(tmpdir(), 'oneroster-sftp-'));
Object.assign(process.env, {
	ONEROSTER_WEB_DB: join(directory, 'districts.sqlite'),
	ONEROSTER_SFTP_DIR: join(directory, 'sftp'),
	ONEROSTER_SFTP_PORT: await port(),
	ONEROSTER_ADMIN_PORT: await port(),
	ONEROSTER_SFTP_TEST_PORT: await port()
});

try {
	// Pin a second, disposable server before preview starts. Never use a developer's external host.
	const identity = join(directory, 'external', 'identity');
	mkdirSync(identity, { recursive: true });
	const key = join(identity, 'id_ed25519');
	execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-f', key]);
	Object.assign(process.env, {
		ONEROSTER_SFTP_MODE: 'managed',
		ONEROSTER_EXTERNAL_SFTP_HOST: '127.0.0.1',
		ONEROSTER_EXTERNAL_SFTP_PORT: await port(),
		ONEROSTER_EXTERNAL_SFTP_PATH: '/incoming',
		ONEROSTER_EXTERNAL_SFTP_FINGERPRINT: execFileSync('ssh-keygen', ['-lf', key + '.pub'], {
			encoding: 'utf8'
		}).split(' ')[1],
		EXTERNAL_TEST_ADMIN_PORT: await port()
	});
	execFileSync('pnpm', ['exec', 'playwright', 'test', ...process.argv.slice(2)], {
		stdio: 'inherit'
	});
} finally {
	execFileSync('pnpm', ['-w', 'sftp:down'], { stdio: 'inherit' });
	rmSync(directory, { recursive: true, force: true });
}
