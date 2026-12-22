import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync, readFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { expect, test, type Page } from '@playwright/test';
import { directory, withSftp } from '../src/lib/server/sftp';
import { districtLogin, saveDistrict } from './district-login';

function service(command: 'up' | 'down') {
	execFileSync('pnpm', ['-w', 'sftp:' + command], { stdio: 'inherit' });
}

async function remove(page: Page, settings: string, cancel = false) {
	await page.goto(settings);
	await page.getByRole('button', { name: 'Delete district', exact: true }).click();
	const dialog = page.getByRole('dialog');
	await expect(dialog).toContainText('SFTP account and uploaded files');
	await dialog.getByRole('button', { name: cancel ? 'Cancel' : 'Delete permanently' }).click();
	if (!cancel) await page.waitForURL('/');
}

test('cancelling preserves access and files, confirming removes the district inbox', async ({
	page
}) => {
	service('up');
	const settings = await saveDistrict(page, 'Cherry Hill');
	const account = await districtLogin(page, settings);
	await withSftp(account, async (sftp) =>
		promisify(sftp.writeFile.bind(sftp))('/test.zip', Buffer.from('original'))
	);
	await remove(page, settings, true);
	await withSftp(account, async (sftp) =>
		expect(await promisify(sftp.readFile.bind(sftp))('/test.zip')).toEqual(Buffer.from('original'))
	);
	await remove(page, settings);
	expect(existsSync(join(directory, 'data', account.username))).toBe(false);
	await expect(withSftp(account, async () => {})).rejects.toThrow();
});

test('restart cleans only the deleted identity after same-name offline recreation', async ({
	page
}) => {
	service('up');
	const original = await saveDistrict(page, 'Lake County');
	const old = await districtLogin(page, original);
	const other = await districtLogin(page, await saveDistrict(page, 'Maple County'));
	for (const account of [old, other]) {
		await withSftp(account, async (sftp) =>
			promisify(sftp.writeFile.bind(sftp))('/test.zip', Buffer.from(account.username))
		);
	}
	await page.goto('/sftp');
	await page.getByRole('button', { name: 'Reveal password' }).click();
	const input = page.getByLabel('SFTP password');
	await expect(input).toHaveAttribute('type', 'text');
	const receiver = { username: 'receiver', password: await input.inputValue() };
	service('down');
	await remove(page, original);
	const replacement = await saveDistrict(page, 'Lake County');
	service('up');
	const fresh = await districtLogin(page, replacement);
	expect(fresh.username).not.toEqual(old.username);
	await withSftp(fresh, async (sftp) =>
		expect(await promisify(sftp.readdir.bind(sftp))('/')).toEqual([])
	);
	expect(existsSync(join(directory, 'data', old.username))).toBe(false);
	await expect(withSftp(old, async () => {})).rejects.toThrow();
	await withSftp(receiver, async (sftp) => {
		const names = (await promisify(sftp.readdir.bind(sftp))('/')).map((file) => file.filename);
		expect(names).not.toContain(old.username);
		expect(names).toContain(fresh.username);
		expect(await promisify(sftp.readFile.bind(sftp))('/' + other.username + '/test.zip')).toEqual(
			Buffer.from(other.username)
		);
	});
});

test('an unclaimed directory matching a pending account survives cleanup', async ({ page }) => {
	service('down');
	const settings = await saveDistrict(page, 'Ridge County');
	await page.goto(settings);
	const username = await page
		.locator('code')
		.filter({ hasText: /^district-/ })
		.innerText();
	const path = join(directory, 'data', username);
	mkdirSync(path, { recursive: true });
	writeFileSync(join(path, 'unrelated'), 'preserve');
	await remove(page, settings);
	service('up');
	expect(readFileSync(join(path, 'unrelated'), 'utf8')).toEqual('preserve');
	renameSync(path, join(directory, 'unclaimed-' + username));
	await page.goto('/sftp');
});
