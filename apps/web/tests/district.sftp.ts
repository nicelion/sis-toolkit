import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { saveDistrict, districtLogin } from './district-login';
import { withSftp, management, adminToken } from '../src/lib/server/sftp';

test('restore a pending account on startup and keep its login after renaming', async ({ page }) => {
	execFileSync('pnpm', ['-w', 'sftp:down']);
	const settings = await saveDistrict(page, 'Fir County');
	execFileSync('pnpm', ['-w', 'sftp:up'], { stdio: 'inherit' });
	await page.goto(settings);
	await expect(page.getByText('Ready', { exact: true })).toBeVisible();
	const password = page.getByLabel('SFTP password');
	await expect(password).toHaveAttribute('type', 'password');
	await page.getByRole('button', { name: 'Reveal password' }).click();
	await expect(password).toHaveAttribute('type', 'text');
	const secret = await password.inputValue();
	expect(secret.length).toBeGreaterThan(24);
	await page.getByLabel('District name').fill('New Fir County');
	await page.getByRole('button', { name: 'Save district' }).click();
	await page.waitForURL('/');
	await page.goto(settings);
	await expect(page.getByText('Ready', { exact: true })).toBeVisible();
	await page.getByRole('button', { name: 'Reveal password' }).click();
	await expect(password).toHaveAttribute('type', 'text');
	expect(await password.inputValue()).toBe(secret);
	await page.getByRole('button', { name: 'Test login' }).click();
	await expect(page.getByText('Login successful')).toBeVisible();
});

test('same-name districts have independent writable inboxes even after account recovery', async ({
	page
}) => {
	execFileSync('pnpm', ['-w', 'sftp:up']);
	const first = await districtLogin(page, await saveDistrict(page, 'Oak County'));
	const second = await districtLogin(page, await saveDistrict(page, 'Oak County'));
	expect(first.username).not.toBe(second.username);
	expect(first.password).not.toBe(second.password);
	for (const account of [first, second]) {
		await withSftp(account, async (sftp) => {
			const write = promisify(sftp.writeFile.bind(sftp));
			await write('/upload', Buffer.from('old'));
			await write('/upload', Buffer.from(account.username));
			await promisify(sftp.rename.bind(sftp))('/upload', '/saved');
		});
	}
	await management(await adminToken(), 'users/' + first.username, 'DELETE');
	await page.goto('/sftp');
	const row = page.getByRole('listitem').filter({ hasText: first.username });
	await row.getByRole('button', { name: 'Retry setup' }).click();
	await expect(row).toContainText('Ready');
	for (const [account, sibling] of [
		[first, second],
		[second, first]
	]) {
		await withSftp(account, async (sftp) => {
			const list = promisify(sftp.readdir.bind(sftp));
			const read = promisify(sftp.readFile.bind(sftp));
			expect((await list('/')).map((entry) => entry.filename)).toEqual(['saved']);
			expect(await read('/saved')).toEqual(Buffer.from(account.username));
			await expect(list('/' + sibling.username)).rejects.toThrow();
			await expect(read('/../' + sibling.username + '/saved')).rejects.toThrow();
		});
	}
	for (const account of [first, second]) {
		await withSftp(account, async (sftp) => {
			await promisify(sftp.unlink.bind(sftp))('/saved');
			expect(await promisify(sftp.readdir.bind(sftp))('/')).toEqual([]);
		});
	}
});
