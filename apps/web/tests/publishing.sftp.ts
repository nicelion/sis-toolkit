import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { withSftp } from '../src/lib/server/sftp';
import { baseline, arrivalDelta } from './saved-exports';

async function download(page: Page) {
	const pending = page.waitForEvent('download');
	await page.getByRole('link', { name: 'Download ZIP' }).click();
	const file = await pending;
	return { name: file.suggestedFilename(), bytes: await readFile(await file.path()) };
}

test('publish two synthetic districts and pick up saved ZIPs as the receiver', async ({ page }) => {
	page.setDefaultTimeout(10000);
	execFileSync('pnpm', ['-w', 'sftp:up']);
	await page.goto('/sftp');
	await page.getByRole('button', { name: 'Reveal password' }).click();
	const password = page.getByLabel('SFTP password');
	await expect(password).toHaveAttribute('type', 'text');
	const receiver = { username: 'receiver', password: await password.inputValue() };

	async function pickup(username: string, zip: Awaited<ReturnType<typeof download>>) {
		await withSftp(receiver, async (sftp) => {
			const dir = '/' + username;
			const files = await promisify(sftp.readdir.bind(sftp))(dir);
			expect(files.map((file) => file.filename)).toEqual([zip.name]);
			expect(await promisify(sftp.readFile.bind(sftp))(dir + '/' + zip.name)).toEqual(zip.bytes);
		});
	}

	const first = await baseline(page, 'Ash Falls');
	await page.getByRole('link', { name: 'Roster exports' }).click();
	await expect(page.getByRole('heading', { name: 'Export history' })).toBeVisible();
	const bulk = await download(page);
	const send = page.getByRole('button', { name: 'Send via SFTP' });
	await send.click();
	await expect(page.getByText(/Delivered via SFTP at/)).toBeVisible();
	await pickup(first.username, bulk);

	await page.getByRole('link', { name: bulk.name }).click();
	const results = page.getByRole('link', { name: 'Receiver results' });
	await results.click();
	await expect(page.getByText('No observations yet.')).toBeVisible();
	await page.getByLabel('Expected receiver behavior').fill('Import all students');
	await page.getByLabel('Import outcome').selectOption('unexpected');
	await page.getByLabel('Observed receiver behavior').fill('Students missing');
	await page.getByRole('button', { name: 'Save observation' }).click();
	await expect(page.getByText('Students missing', { exact: true })).toBeVisible();

	await page.getByRole('link', { name: 'Export preview' }).click();
	await page.getByRole('button', { name: 'Send again' }).click();
	await page.getByText('Delivery attempts (2)').click();
	await expect(page.getByText('Delivered', { exact: true })).toHaveCount(2);
	await pickup(first.username, bulk);
	await results.click();
	await expect(page.getByRole('heading', { name: 'Initial import' })).toHaveCount(1);
	await expect(page.locator('dd').filter({ hasText: /^Unexpected$/ })).toHaveCount(1);
	await expect(page.getByText('Students missing', { exact: true })).toBeVisible();

	const second = await baseline(page, 'Birch Valley');
	await page.getByRole('link', { name: 'Roster exports' }).click();
	await arrivalDelta(page);
	const delta = await download(page);
	execFileSync('pnpm', ['-w', 'sftp:down']);
	try {
		await send.click();
		await expect(page.getByRole('alert')).toContainText('pnpm sftp:up');
	} finally {
		execFileSync('pnpm', ['-w', 'sftp:up']);
	}
	await page.reload();
	await expect(page.getByText('Delivery attempts (1)')).toBeVisible();
	const file = '/' + delta.name;
	const conflict = Buffer.from('external file');
	await withSftp(second, async (sftp) => {
		expect(await promisify(sftp.readdir.bind(sftp))('/')).toEqual([]);
		await promisify(sftp.writeFile.bind(sftp))(file, conflict);
	});
	const retry = page.getByRole('button', { name: 'Retry upload' });
	await retry.click();
	await expect(page.getByRole('alert')).toContainText(/rename or remove/i);
	await pickup(second.username, { name: delta.name, bytes: conflict });
	await withSftp(second, async (sftp) => promisify(sftp.unlink.bind(sftp))(file));
	await retry.click();
	await expect(page.getByText(/Delivered via SFTP at/)).toBeVisible();
	await page.reload();
	await page.getByText('Delivery attempts (3)').click();
	await expect(page.locator('details li strong')).toHaveText(['Delivered', 'Failed', 'Failed']);
	await results.click();
	await expect(page.getByText('No observations yet.')).toBeVisible();

	for (const [account, other, zip] of [
		[first, second, delta],
		[second, first, bulk]
	] as const) {
		const dir = '/' + other.username;
		const path = dir + '/' + zip.name;
		await withSftp(account, async (sftp) => {
			await expect(promisify(sftp.readdir.bind(sftp))(dir)).rejects.toThrow();
			await expect(promisify(sftp.readFile.bind(sftp))(path)).rejects.toThrow();
		});
		await withSftp(receiver, async (sftp) => {
			await expect(promisify(sftp.writeFile.bind(sftp))(path, conflict)).rejects.toThrow();
			await expect(promisify(sftp.rename.bind(sftp))(path, path + '.moved')).rejects.toThrow();
			await expect(promisify(sftp.unlink.bind(sftp))(path)).rejects.toThrow();
		});
		await pickup(other.username, zip);
	}
});
