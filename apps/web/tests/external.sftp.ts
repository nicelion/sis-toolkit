import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { adminToken, directory, management } from '../src/lib/server/sftp';
import { saveDistrict } from './district-login';

test('send to an externally provisioned district without local SFTPGo and leave its inbox alone', async ({
	page
}) => {
	const root = join(dirname(directory), 'external');
	const env = {
		...process.env,
		ONEROSTER_WEB_DB: join(root, 'test.sqlite'),
		ONEROSTER_SFTP_DIR: root,
		ONEROSTER_ADMIN_PORT: process.env.EXTERNAL_TEST_ADMIN_PORT,
		ONEROSTER_SFTP_PORT: process.env.ONEROSTER_EXTERNAL_SFTP_PORT
	};
	if (
		!env.ONEROSTER_ADMIN_PORT ||
		!env.ONEROSTER_SFTP_PORT ||
		!process.env.ONEROSTER_SFTP_TEST_PORT
	)
		throw Error('Use pnpm test:sftp');
	const username = 'district-test';
	const password = randomUUID();
	const incoming = join(root, 'data', username, 'incoming');
	try {
		execFileSync('pnpm', ['-w', 'sftp:up'], { env });
		const admin = 'http://127.0.0.1:' + env.ONEROSTER_ADMIN_PORT + '/api/v2';
		const auth = Buffer.from(
			'admin:' + readFileSync(join(root, 'admin-password'), 'utf8')
		).toString('base64');
		const { access_token } = await (
			await fetch(admin + '/token', { headers: { Authorization: 'Basic ' + auth } })
		).json();
		const headers = { Authorization: 'Bearer ' + access_token, 'Content-Type': 'application/json' };
		const added = await fetch(admin + '/users', {
			method: 'POST',
			headers,
			body: JSON.stringify({
				username,
				password,
				status: 1,
				home_dir: '/srv/sftpgo/data/' + username,
				permissions: { '/': ['*'] }
			})
		});
		expect(added.ok).toBe(true);
		mkdirSync(incoming, { recursive: true });
		execFileSync('pnpm', ['-w', 'sftp:up']);
		const settings = await saveDistrict(page, 'External district', 'external');
		const district = settings.split('?')[0];
		const user = 'users/district-' + district.split('/').pop();
		expect(await management(await adminToken(), user)).toBeUndefined();
		execFileSync('pnpm', ['-w', 'sftp:up']);
		expect(await management(await adminToken(), user)).toBeUndefined();
		execFileSync('pnpm', ['-w', 'sftp:down']);
		await page.goto(settings);
		await expect(page.getByLabel('SFTP account mode')).toHaveValue('external');
		await page.getByLabel('External username').fill(username);
		await page.getByLabel('External password').fill('wrong');
		const save = page.getByRole('button', { name: 'Save SFTP settings' });
		await save.click();
		const login = page.getByRole('button', { name: 'Test login' });
		await login.click();
		await expect(page.getByText(/Check the external server/)).toBeVisible();
		await page.getByLabel('External password').fill(password);
		await save.click();
		await expect(page.getByText('SFTP settings saved.')).toBeVisible();
		await page.reload();
		await expect(page.getByLabel('External username')).toHaveValue(username);
		expect(await page.content()).not.toContain(password);
		await login.click();
		await expect(page.getByText('Login successful')).toBeVisible();
		await page.goto(district + '/exports');
		await page.getByRole('button', { name: 'Generate baseline' }).click();
		await page.getByRole('button', { name: 'Create complete Bulk export' }).click();
		const download = page.waitForEvent('download');
		await page.getByRole('link', { name: 'Download ZIP' }).first().click();
		const file = await download;
		await page.getByRole('button', { name: 'Send via SFTP' }).click();
		await expect(page.getByText(/Delivered via SFTP at/)).toBeVisible();
		const bytes = readFileSync(await file.path());
		expect(readFileSync(join(incoming, file.suggestedFilename()))).toEqual(bytes);
		await page.goto(settings);
		await page.getByRole('button', { name: 'Delete district' }).click();
		await page.getByRole('button', { name: 'Delete permanently' }).click();
		await page.waitForURL('/');
		expect((await fetch(admin + '/users/' + username, { headers })).ok).toBe(true);
		expect(readFileSync(join(incoming, file.suggestedFilename()))).toEqual(bytes);
	} finally {
		execFileSync('pnpm', ['-w', 'sftp:down'], { env });
	}
});

test('switching an existing district preserves its managed inbox and never resets the external account', async ({
	page
}) => {
	execFileSync('pnpm', ['-w', 'sftp:up']);
	const settings = await saveDistrict(page, 'Switching District');
	await page.goto(settings);
	const mode = page.getByLabel('SFTP account mode');
	const save = page.getByRole('button', { name: 'Save SFTP settings' });
	await expect(page.getByText('Ready', { exact: true })).toBeVisible();
	const login = await page
		.locator('code')
		.filter({ hasText: /^district-/ })
		.innerText();
	await mode.selectOption('external');
	await page.getByLabel('District name').fill('Unsaved name');
	await page.getByLabel('External username').fill('outside');
	await page.getByLabel('External password').fill(randomUUID());
	await save.click();
	await expect(page.getByText('SFTP settings saved.')).toBeVisible();
	await expect(page.getByLabel('District name')).toHaveValue('Unsaved name');
	await page.goto('/sftp');
	await expect(page.getByText(login, { exact: true })).toHaveCount(0);
	if (!process.env.ONEROSTER_SFTP_TEST_PORT) throw Error('Use pnpm test:sftp');
	execFileSync('pnpm', ['-w', 'sftp:reset'], { input: 'RESET\n' });
	expect(await management(await adminToken(), 'users/outside')).toBeUndefined();
	await page.goto(settings);
	await expect(page.getByLabel('External username')).toHaveValue('outside');
	await mode.selectOption('managed');
	await save.click();
	await expect(page.getByText(login, { exact: true })).toBeVisible();
	await page.getByRole('button', { name: 'Test login' }).click();
	await expect(page.getByText('Login successful')).toBeVisible();
});
