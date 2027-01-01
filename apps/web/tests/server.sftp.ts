import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';

function command(name: string) {
	execFileSync('pnpm', ['-w', name], { stdio: 'inherit' });
}

function hostKey() {
	return execFileSync(
		'ssh-keyscan',
		['-T', '3', '-p', process.env.ONEROSTER_SFTP_PORT!, '-t', 'ed25519', '127.0.0.1'],
		{ encoding: 'utf8' }
	);
}

test('bootstrap and restart local SFTPGo', async ({ page }) => {
	command('sftp:up');
	await page.goto('/sftp');
	const status = page.getByRole('status');
	await expect(status).toContainText('Online');
	const key = hostKey();
	expect(key).toContain('ssh-ed25519');
	command('sftp:down');
	await page.getByRole('button', { name: 'Test connection' }).click();
	await expect(status).toContainText('Offline');
	command('sftp:up');
	await page.getByRole('button', { name: 'Test connection' }).click();
	await expect(status).toContainText('Online');
	expect(hostKey()).toBe(key);
});
