import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { baseline, arrivalDelta } from './saved-exports';
import { saveDistrict, type districtLogin } from './district-login';
import { directory, withSftp, management, adminToken } from '../src/lib/server/sftp';

test.beforeAll(() => {
	execFileSync('pnpm', ['-w', 'sftp:up']);
});

test.beforeEach(({ page }) => {
	page.setDefaultTimeout(8000);
});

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
	await arrivalDelta(page);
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
	// Allow time for a competing login and simulated mount corruption during upload.
	await management(token, path, 'PUT', {
		...user,
		upload_bandwidth: Math.max(1, Math.floor(bytes.length / 2048))
	});
	const home = directory + '/data/' + account.username;
	await page.getByRole('button', { name: 'Send via SFTP' }).click();
	await expect.poll(async () => (await readdir(home)).length, { intervals: [50] }).toBe(1);
	const [entry] = await readdir(home);
	expect(entry).toMatch(/\.part$/);
	await expect(
		withSftp(account, (sftp) => promisify(sftp.readdir.bind(sftp))('/'))
	).rejects.toThrow();
	await writeFile(home + '/' + entry, Buffer.from([0]), { flag: 'r+' });
	await expect(page.getByRole('alert')).toContainText('verify', { timeout: 10000 });
	expect(await readdir(home)).toEqual([]);
});

test('replay the saved ZIP and recreate a missing destination', async ({ page }) => {
	const account = await baseline(page);
	await deliver(page, account);
	const inspect = () =>
		withSftp(account, async (sftp) => {
			const entries = await promisify(sftp.readdir.bind(sftp))('/');
			expect(entries).toHaveLength(1);
			const [entry] = entries;
			const file = '/' + entry.filename;
			return {
				file,
				mtime: entry.attrs.mtime,
				content: await promisify(sftp.readFile.bind(sftp))(file)
			};
		});
	const { file, mtime, content } = await inspect();
	await expect.poll(() => Math.floor(Date.now() / 1000)).toBeGreaterThan(mtime);
	const replay = page.getByRole('button', { name: 'Send again' });
	await replay.click();
	await expect(page.getByText('Delivery attempts (2)')).toBeVisible();
	const resent = await inspect();
	expect(resent.mtime).toBeGreaterThan(mtime);
	expect(resent.content).toEqual(content);
	await withSftp(account, (sftp) => promisify(sftp.unlink.bind(sftp))(file));
	await replay.click();
	await expect(page.getByText('Delivery attempts (3)')).toBeVisible();
	expect((await inspect()).content).toEqual(content);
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

test('a district client holds exclusive access until it disconnects', async ({ page }) => {
	const account = await baseline(page);
	await deliver(page, account);
	await withSftp(account, async (sftp) => {
		const [entry] = await promisify(sftp.readdir.bind(sftp))('/');
		await page.getByRole('button', { name: 'Send again' }).click();
		await expect(page.getByRole('alert')).toContainText('disconnect');
		const [after] = await promisify(sftp.readdir.bind(sftp))('/');
		expect(after.filename).toBe(entry.filename);
		expect(after.attrs.mtime).toBe(entry.attrs.mtime);
	});
	await page.getByRole('button', { name: 'Retry upload' }).click();
	await expect(page.getByText(/Delivered via SFTP at/).first()).toBeVisible();
	await page.getByText('Delivery attempts (3)').click();
	await expect(page.getByText('Delivered', { exact: true })).toHaveCount(2);
});

test('closing SSH after publication cannot report a failed local operation', async ({ page }) => {
	const account = await baseline(page);
	try {
		const outcome = await withSftp(account, async (sftp) => {
			const closed = new Promise<void>((resolve) => sftp.once('close', () => resolve()));
			await promisify(sftp.writeFile.bind(sftp))('/upload.part', Buffer.from('verified'));
			const home = directory + '/data/' + account.username;
			const { link, unlink } = await import('node:fs/promises');
			await link(home + '/upload.part', home + '/published.zip');
			execFileSync('pnpm', ['-w', 'sftp:down']);
			await closed;
			await unlink(home + '/upload.part');
			return 'published';
		});
		expect(outcome).toBe('published');
	} finally {
		execFileSync('pnpm', ['-w', 'sftp:up']);
	}
});
