import { promisify } from 'node:util';
import { districtLogin, saveDistrict } from './district-login';
import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, renameSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { directory, adminToken, management, withSftp } from '../src/lib/server/sftp';

function start() {
	execFileSync('pnpm', ['-w', 'sftp:up'], { stdio: 'inherit' });
}

test('bootstrap a masked receiver login and recover it with the original password', async ({
	page,
	context
}) => {
	start();
	await context.grantPermissions(['clipboard-read', 'clipboard-write']);
	await page.goto('/sftp');
	const input = page.getByLabel('SFTP password');
	await expect(input).toHaveAttribute('type', 'password');
	await page.getByRole('button', { name: 'Copy username' }).click();
	await expect(page.getByText('Copied')).toBeVisible();
	const username = await page.evaluate(() => navigator.clipboard.readText());
	expect(username).toBe('receiver');
	await page.getByRole('button', { name: 'Reveal password' }).click();
	await expect(input).toHaveAttribute('type', 'text');
	const password = await input.inputValue();
	await page.getByRole('button', { name: 'Hide password' }).click();
	await page.getByRole('button', { name: 'Copy password' }).click();
	await expect(page.getByText('Copied')).toBeVisible();
	expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(password);
	await withSftp({ username, password }, async () => {});
	await management(await adminToken(), 'users/' + username, 'DELETE');
	start();
	await withSftp({ username, password }, async () => {});
});

test('receiver can only list and download across same-name district inboxes', async ({ page }) => {
	start();
	const settings = await saveDistrict(page, 'Ash County');
	const first = await districtLogin(page, settings);
	const second = await districtLogin(page, await saveDistrict(page, 'Ash County'));
	for (const account of [first, second]) {
		await withSftp(account, async (sftp) => {
			await promisify(sftp.writeFile.bind(sftp))('/test.zip', Buffer.from(account.username));
		});
	}
	await page.goto('/sftp');
	await page.getByRole('button', { name: 'Reveal password' }).click();
	const input = page.getByLabel('SFTP password');
	await expect(input).toHaveAttribute('type', 'text');
	const receiver = { username: 'receiver', password: await input.inputValue() };
	async function checkInboxes() {
		await withSftp(receiver, async (sftp) => {
			const list = promisify(sftp.readdir.bind(sftp));
			const read = promisify(sftp.readFile.bind(sftp));
			const write = promisify(sftp.writeFile.bind(sftp));
			const names = (await list('/')).map((e) => e.filename);
			await expect(write('/new', Buffer.from('changed'))).rejects.toThrow();
			for (const { username } of [first, second]) {
				expect(names).toContain(username);
				const dir = '/' + username;
				expect((await list(dir)).map((e) => e.filename)).toEqual(['test.zip']);
				const path = dir + '/test.zip';
				await expect(write(dir + '/new', Buffer.from('changed'))).rejects.toThrow();
				await expect(write(path, Buffer.from('changed'))).rejects.toThrow();
				await expect(promisify(sftp.rename.bind(sftp))(path, dir + '/moved')).rejects.toThrow();
				await expect(promisify(sftp.unlink.bind(sftp))(path)).rejects.toThrow();
				expect(await read(path)).toEqual(Buffer.from(username));
			}
		});
	}
	await checkInboxes();
	await page.goto(settings);
	await page.getByLabel('District name').fill('Renamed County');
	await page.getByRole('button', { name: 'Save district' }).click();
	await page.waitForURL('/');
	await management(await adminToken(), 'users/receiver', 'DELETE');
	start();
	await checkInboxes();
});

test('recovery requires original passwords even when the accounts are missing', async ({
	page
}) => {
	start();
	const district = await districtLogin(page, await saveDistrict(page, 'Recovery'));
	const token = await adminToken();
	const reference = readdirSync(directory).find(
		(name) =>
			name.startsWith('password-') &&
			readFileSync(join(directory, name), 'utf8') === district.password
	)!;
	for (const [username, file] of [
		['receiver', 'password-receiver'],
		[district.username, reference]
	]) {
		const path = join(directory, file);
		await management(token, 'users/' + username, 'DELETE');
		renameSync(path, path + '.backup');
		try {
			if (username === 'receiver') expect(start).toThrow();
			else start();
			expect(existsSync(path)).toBe(false);
			expect(await management(token, 'users/' + username)).toBeUndefined();
		} finally {
			renameSync(path + '.backup', path);
			start();
		}
	}
	await withSftp(district, async () => {});
});
