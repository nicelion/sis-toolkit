import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { saveDistrict, districtLogin } from './district-login';
import { directory, withSftp, management, adminToken } from '../src/lib/server/sftp';

test.beforeAll(() => {
	execFileSync('pnpm', ['-w', 'sftp:up']);
});

test.beforeEach(({ page }) => {
	page.setDefaultTimeout(8000);
});

async function baseline(page: Page) {
	const settings = await saveDistrict(page, 'Pine District ' + test.info().testId.slice(-8));
	const account = await districtLogin(page, settings);
	await page.goto(settings.split('?')[0] + '/exports');
	await page.getByRole('button', { name: 'Generate baseline' }).click();
	await page.getByRole('button', { name: 'Create complete Bulk export' }).click();
	await expect(page.getByRole('heading', { name: 'Export preview' })).toBeVisible();
	return account;
}

async function deliver(page: Page, account: Awaited<ReturnType<typeof districtLogin>>) {
	const download = page.waitForEvent('download');
	await page.getByRole('link', { name: 'Download ZIP' }).first().click();
	const file = await download;
	const successes = page.getByText(/Delivered via SFTP at/);
	const previous = await successes.count();
	await page.getByRole('button', { name: 'Send via SFTP' }).first().click();
	await expect(successes).toHaveCount(previous + 1);
	await withSftp(account, async (sftp) => {
		expect(await promisify(sftp.readFile.bind(sftp))('/' + file.suggestedFilename())).toEqual(
			await readFile(await file.path())
		);
	});
}

test('send the saved bulk ZIP from preview after account removal', async ({ page }) => {
	const account = await baseline(page);
	await management(await adminToken(), 'users/' + account.username, 'DELETE');
	await deliver(page, account);
});

test('send custom, omission, exchange and delta ZIPs from history and preview', async ({
	page
}) => {
	const account = await baseline(page);
	const history = page.getByRole('link', { name: 'Roster exports' });
	await history.click();
	await expect(page.getByRole('heading', { name: 'Export history' })).toBeVisible();
	const exportsUrl = page.url();
	await page.getByText('Custom file-selection test', { exact: true }).click();
	await page.getByRole('button', { name: 'Clear all' }).click();
	await page.getByRole('checkbox', { name: /^orgs.csv/ }).check();
	await page.getByRole('button', { name: 'Create custom export' }).click();
	await expect(page.getByRole('heading', { name: 'Export preview' })).toBeVisible();
	await history.click();
	await expect(page.getByRole('heading', { name: 'Export history' })).toBeVisible();
	await deliver(page, account);
	await page.getByRole('link', { name: 'Bulk omission test' }).click();
	await page.getByLabel('Published user').selectOption({ index: 1 });
	await page.getByRole('button', { name: 'Preview omission' }).click();
	await page.getByRole('button', { name: 'Create omission ZIP' }).click();
	await deliver(page, account);
	await history.click();
	await page.getByRole('link', { name: 'Exchange profiles' }).click();
	await page.getByLabel('Profile name').fill('Registrar');
	await page.getByRole('button', { name: 'Save profile and ZIP' }).click();
	await expect(page.getByRole('link', { name: 'Download Registrar' })).toBeVisible();
	await page.goto(exportsUrl);
	await expect(page.getByRole('link', { name: 'Download ZIP' })).toHaveCount(4);
	await deliver(page, account);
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
	await history.click();
	await page.getByRole('button', { name: 'Create Delta export' }).click();
	await expect(page.getByRole('heading', { name: 'Export preview' })).toBeVisible();
	await deliver(page, account);
	await withSftp(account, async (sftp) =>
		expect(await promisify(sftp.readdir.bind(sftp))('/')).toHaveLength(4)
	);
});

test('reject another district and preserve an existing file', async ({ page }) => {
	const other = (await saveDistrict(page, 'Other')).split('?')[0];
	const account = await baseline(page);
	const url = new URL(page.url());
	const cross = other + '/exports/' + url.pathname.split('/').pop() + '/send';
	expect((await page.request.post(cross, { headers: { Origin: url.origin } })).status()).toBe(404);
	const download = page.waitForEvent('download');
	await page.getByRole('link', { name: 'Download ZIP' }).click();
	const saved = await download;
	const file = '/' + saved.suggestedFilename();
	const existing = await readFile(await saved.path());
	existing[0] ^= 1;
	await withSftp(account, async (sftp) => promisify(sftp.writeFile.bind(sftp))(file, existing));
	await page.getByRole('button', { name: 'Send via SFTP' }).click();
	await expect(page.getByRole('alert')).toContainText(/rename or remove/i);
	await withSftp(account, async (sftp) => {
		expect(await promisify(sftp.readFile.bind(sftp))(file)).toEqual(existing);
		expect(await promisify(sftp.readdir.bind(sftp))('/')).toHaveLength(1);
		await promisify(sftp.unlink.bind(sftp))(file);
	});
	await page.getByRole('button', { name: 'Retry upload' }).click();
	await expect(page.getByText(/Delivered via SFTP at/)).toBeVisible();
	await withSftp(account, async (sftp) => {
		expect(await promisify(sftp.readFile.bind(sftp))(file)).toEqual(
			await readFile(await saved.path())
		);
	});
});

test('a mismatched pin prevents upload', async ({ page }) => {
	const account = await baseline(page);
	const pin = directory + '/identity/id_ed25519.pub';
	const original = await readFile(pin);
	try {
		await writeFile(pin, 'ssh-ed25519 ZGlmZmVyZW50');
		await page.getByRole('button', { name: 'Send via SFTP' }).click();
		await expect(page.getByRole('alert')).toContainText('host key');
	} finally {
		await writeFile(pin, original);
	}
	await withSftp(account, async (sftp) =>
		expect(await promisify(sftp.readdir.bind(sftp))('/')).toEqual([])
	);
});

test('failed read-back verification leaves no ZIP or partial file', async ({ page }) => {
	const account = await baseline(page);
	const token = await adminToken();
	const path = 'users/' + account.username;
	const user = await management<Record<string, unknown>>(token, path);
	await management(token, path, 'PUT', {
		...user,
		permissions: { '/': ['list', 'upload', 'delete_files'] }
	});
	await page.getByRole('button', { name: 'Send via SFTP' }).click();
	await expect(page.getByRole('alert')).toContainText('verify');
	await withSftp(account, async (sftp) =>
		expect(await promisify(sftp.readdir.bind(sftp))('/')).toEqual([])
	);
});

test('reject changed bytes after upload before publishing', async ({ page }) => {
	const account = await baseline(page);
	const token = await adminToken();
	const path = 'users/' + account.username;
	const user = await management<Record<string, unknown>>(token, path);
	const download = page.waitForEvent('download');
	await page.getByRole('link', { name: 'Download ZIP' }).click();
	const bytes = await readFile(await (await download).path());
	// Give another district client time to change the first byte during transfer.
	await management(token, path, 'PUT', {
		...user,
		upload_bandwidth: Math.max(1, Math.floor(bytes.length / 2048))
	});
	await withSftp(account, async (sftp) => {
		const list = promisify(sftp.readdir.bind(sftp));
		await page.getByRole('button', { name: 'Send via SFTP' }).click();
		await expect
			.poll(async () => (await list('/')).some((file) => file.attrs.size > 0), { intervals: [50] })
			.toBe(true);
		const [entry] = await list('/');
		expect(entry.filename).not.toMatch(/\.zip$/i);
		const handle = await promisify(sftp.open.bind(sftp))('/' + entry.filename, 'r+');
		await promisify(sftp.write.bind(sftp))(handle, Buffer.from([0]), 0, 1, 0);
		await promisify(sftp.close.bind(sftp))(handle);
		await expect(page.getByRole('alert')).toContainText('verify', { timeout: 10000 });
		expect(await list('/')).toEqual([]);
	});
});

test('replay the saved ZIP and recreate a missing destination', async ({ page }) => {
	const account = await baseline(page);
	await deliver(page, account);
	await withSftp(account, async (sftp) => {
		const list = promisify(sftp.readdir.bind(sftp));
		const read = promisify(sftp.readFile.bind(sftp));
		const [entry] = await list('/');
		const file = '/' + entry.filename;
		const content = await read(file);
		await expect.poll(() => Math.floor(Date.now() / 1000)).toBeGreaterThan(entry.attrs.mtime);
		const replay = page.getByRole('button', { name: 'Send again' });
		await replay.click();
		await expect(page.getByText('Delivery attempts (2)')).toBeVisible();
		expect(await list('/')).toHaveLength(1);
		expect((await list('/'))[0].attrs.mtime).toBeGreaterThan(entry.attrs.mtime);
		expect(await read(file)).toEqual(content);
		await promisify(sftp.unlink.bind(sftp))(file);
		await replay.click();
		await expect(page.getByText('Delivery attempts (3)')).toBeVisible();
		expect(await read(file)).toEqual(content);
	});
});

test('concurrent sends take turns on a single-session inbox', async ({ page }) => {
	const account = await baseline(page);
	const path = 'users/' + account.username;
	const token = await adminToken();
	const user = await management<Record<string, unknown>>(token, path);
	await management(token, path, 'PUT', { ...user, max_sessions: 1, upload_bandwidth: 64 });
	const url = new URL(page.url());
	const send = () => page.request.post(url.pathname + '/send', { headers: { Origin: url.origin } });
	const responses = await Promise.all([send(), send()]);
	for (const response of responses) expect(await response.json()).toHaveProperty('completedAt');
	await page.reload();
	await page.getByText('Delivery attempts (2)').click();
	await expect(page.getByText('Delivered', { exact: true })).toHaveCount(2);
});

test('preserve an unreadable destination and show recovery steps', async ({ page }) => {
	const account = await baseline(page);
	await deliver(page, account);
	const path = 'users/' + account.username;
	const token = await adminToken();
	const user = await management<Record<string, unknown>>(token, path);
	const contents = () =>
		withSftp(account, async (sftp) => {
			const [file] = await promisify(sftp.readdir.bind(sftp))('/');
			return promisify(sftp.readFile.bind(sftp))('/' + file.filename);
		});
	const before = await contents();
	await management(token, path, 'PUT', {
		...user,
		filters: { file_patterns: [{ path: '/', denied_patterns: ['*.zip'] }] }
	});
	try {
		await page.getByRole('button', { name: 'Send again' }).click();
		await expect(page.getByRole('alert')).toContainText(/rename or remove/i);
	} finally {
		await management(token, path, 'PUT', user);
	}
	expect(await contents()).toEqual(before);
});

test('reopen history on a fresh web server and recover without automatic delivery', async ({
	page
}) => {
	const account = await baseline(page);
	const url = new URL(page.url());
	execFileSync('pnpm', ['-w', 'sftp:down']);
	try {
		await page.getByRole('button', { name: 'Send via SFTP' }).click();
		await expect(page.getByRole('alert')).toContainText('pnpm sftp:up');
	} finally {
		execFileSync('pnpm', ['-w', 'sftp:up']);
	}
	const { preview } = await import('vite');
	const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
	try {
		const address = server.httpServer.address();
		if (!address || typeof address === 'string') throw Error('Expected preview port');
		url.port = String(address.port);
		await page.goto(url.href);
		await expect(page.getByText('Delivery attempts (1)')).toBeVisible();
		await withSftp(account, async (sftp) =>
			expect(await promisify(sftp.readdir.bind(sftp))('/')).toEqual([])
		);
		await page.getByRole('button', { name: 'Retry upload' }).click();
		await expect(page.getByText(/Delivered via SFTP at/)).toBeVisible();
	} finally {
		await server.close();
	}
	await page.goto(url.pathname);
	await expect(page.getByText('Delivery attempts (2)')).toBeVisible();
});
