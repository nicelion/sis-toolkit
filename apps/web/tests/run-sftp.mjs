import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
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
	execFileSync('pnpm', ['exec', 'playwright', 'test', ...process.argv.slice(2)], {
		stdio: 'inherit'
	});
} finally {
	execFileSync('pnpm', ['-w', 'sftp:down'], { stdio: 'inherit' });
	rmSync(directory, { recursive: true, force: true });
}
