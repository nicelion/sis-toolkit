import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig } from '@playwright/test';

const sftp = process.env.ONEROSTER_SFTP_TEST_PORT;
const port = Number(sftp ?? 4173);
const url = 'http://127.0.0.1:' + port;
const databaseDirectory = mkdtempSync(join(tmpdir(), 'oneroster-web-e2e-'));
process.on('exit', () => rmSync(databaseDirectory, { recursive: true, force: true }));

export default defineConfig({
	webServer: {
		command:
			'pnpm exec turbo run build --filter=@nicelion/oneroster-web --filter=@nicelion/oneroster-cli && pnpm preview --strictPort --port ' +
			port,
		url,
		env: sftp
			? {}
			: {
					ONEROSTER_SFTP_MODE: 'managed',
					ONEROSTER_ADMIN_PORT: '8080',
					ONEROSTER_SFTP_PORT: '2022',
					ONEROSTER_SFTP_DIR: join(databaseDirectory, 'sftp'),
					ONEROSTER_WEB_DB: join(databaseDirectory, 'districts.sqlite')
				}
	},
	use: { baseURL: url },
	...(sftp && { workers: 1, timeout: 120000 }),
	testMatch: sftp ? '**/*.sftp.ts' : '**/*.e2e.{ts,js}'
});
