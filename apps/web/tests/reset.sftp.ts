import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { districtLogin, saveDistrict } from './district-login';
import { readFile } from 'node:fs/promises';
import { adminToken, directory, management, withSftp } from '../src/lib/server/sftp';

function reset(answer: string) {
	if (
		!process.env.ONEROSTER_SFTP_TEST_PORT ||
		!process.env.ONEROSTER_SFTP_DIR ||
		!process.env.ONEROSTER_WEB_DB
	)
		throw new Error('Run with pnpm test:sftp.');
	return execFileSync('pnpm', ['-w', 'sftp:reset'], { input: answer, encoding: 'utf8' });
}

test('cancel reset without changing an inbox', async ({ page }) => {
	execFileSync('pnpm', ['-w', 'sftp:up']);
	const account = await districtLogin(page, await saveDistrict(page, 'Cancel'));
	const bytes = Buffer.from('keep');
	await withSftp(account, (sftp) => promisify(sftp.writeFile.bind(sftp))('/saved.zip', bytes));
	expect(reset('yes\n')).toContain('Cancelled');
	expect(reset('')).toContain('Cancelled');
	await withSftp(account, async (sftp) => {
		expect(await promisify(sftp.readFile.bind(sftp))('/saved.zip')).toEqual(bytes);
	});
});

test('confirmed reset empties managed inboxes, retains logins and leaves saved exports and unrelated users intact', async ({
	page
}) => {
	execFileSync('pnpm', ['-w', 'sftp:up']);
	const pin = directory + '/identity/id_ed25519.pub';
	const key = await readFile(pin);
	const settings = await saveDistrict(page, 'Reset');
	const first = await districtLogin(page, settings);
	const second = await districtLogin(page, await saveDistrict(page, 'Reset sibling'));
	await page.goto('/sftp');
	await page.getByRole('button', { name: 'Reveal password' }).click();
	const input = page.getByLabel('SFTP password');
	await expect(input).toHaveAttribute('type', 'text');
	const receiver = { username: 'receiver', password: await input.inputValue() };
	const token = await adminToken();
	const other = { username: 'district-unrelated', password: 'Test-password-1234' };
	await management(token, 'users', 'POST', {
		...other,
		status: 1,
		home_dir: '/srv/sftpgo/data/' + other.username,
		permissions: { '/': ['list', 'download', 'upload'] }
	});
	const bytes = Buffer.from('example');
	for (const account of [second, other])
		await withSftp(account, (sftp) => promisify(sftp.writeFile.bind(sftp))('/note', bytes));

	await page.goto(settings.split('?')[0] + '/exports');
	await page.getByRole('button', { name: 'Generate baseline' }).click();
	await expect(page.getByLabel('Generation timing')).toBeVisible();
	await page.getByRole('link', { name: 'District settings' }).click();
	await page.getByRole('link', { name: 'Roster changes' }).click();
	await page.getByLabel('Effective date').fill('2026-10-01');
	await page.getByRole('checkbox', { name: 'Student arrivals' }).check();
	await page.getByLabel('Student arrival school').selectOption({ index: 1 });
	await page.getByLabel('Arrival grade').selectOption({ index: 1 });
	await page.getByLabel('Parents per arriving student').fill('0');
	await page.getByLabel('Student arrival count').fill('1');
	await page.getByRole('button', { name: 'Preview changes' }).click();
	await page.getByRole('button', { name: 'Save roster scenario' }).click();
	await expect(page.getByRole('heading', { name: 'Roster revision 2' })).toBeVisible();
	await page.getByRole('link', { name: 'Roster exports' }).click();
	await page.getByRole('button', { name: 'Create Delta export' }).click();
	const download = page.getByRole('link', { name: 'Download ZIP' });
	await expect(download).toBeVisible();
	const preview = page.url();
	const zip = async () => {
		const result = page.waitForEvent('download');
		await download.click();
		return readFile(await (await result).path());
	};
	const saved = await zip();
	await page.getByRole('button', { name: 'Send via SFTP' }).click();
	await expect(page.getByText(/Delivered via SFTP at/).first()).toBeVisible();
	await page.getByRole('link', { name: 'Receiver results' }).click();
	await page.getByLabel('Expected receiver behavior').fill('Import the new student');
	await page.getByRole('button', { name: 'Save observation' }).click();
	await expect(page.getByText('Import the new student')).toBeVisible();

	// Simulate an administrator changing managed credentials outside the app.
	for (const { username } of [second, receiver]) {
		const path = 'users/' + username;
		const user = await management<Record<string, unknown>>(token, path);
		await management(token, path, 'PUT', { ...user, password: 'Changed-for-test-1234' });
	}
	reset('RESET\n');
	expect(await readFile(pin)).toEqual(key);
	for (const account of [first, second])
		await withSftp(account, async (sftp) => {
			expect(await promisify(sftp.readdir.bind(sftp))('/')).toEqual([]);
		});
	await withSftp(receiver, async (sftp) => {
		for (const account of [first, second])
			expect(await promisify(sftp.readdir.bind(sftp))('/' + account.username)).toEqual([]);
		await expect(
			promisify(sftp.writeFile.bind(sftp))('/' + first.username + '/note', bytes)
		).rejects.toThrow();
	});
	await withSftp(second, (sftp) => promisify(sftp.writeFile.bind(sftp))('/note', bytes));
	await withSftp(first, async (sftp) => {
		await expect(
			promisify(sftp.readFile.bind(sftp))('/../' + second.username + '/note')
		).rejects.toThrow();
	});
	await withSftp(other, async (sftp) => {
		expect(await promisify(sftp.readFile.bind(sftp))('/note')).toEqual(bytes);
	});
	await page.reload();
	await expect(page.getByText('Import the new student')).toBeVisible();
	await page.goto(preview);
	await expect(page.getByText('Delivery attempts (1)')).toBeVisible();
	expect(await zip()).toEqual(saved);
	await page.getByRole('link', { name: 'Roster exports' }).click();
	const revisions = page.getByLabel('Source revision');
	await expect(revisions).toContainText('Revision 1 (baseline)');
	await expect(revisions).toContainText('Revision 2 (2026-10-01)');
});
