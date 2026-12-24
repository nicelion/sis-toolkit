import { expect, test } from '@playwright/test';
import { saveDistrict } from '../../tests/district-login';

test('show upload progress and an actionable offline failure without losing the download', async ({
	page
}) => {
	const settings = await saveDistrict(page, 'Offline County');
	await page.goto(settings.split('?')[0] + '/exports');
	await page.getByRole('button', { name: 'Generate baseline' }).click();
	await page.getByRole('button', { name: 'Create complete Bulk export' }).click();
	const pending = page.getByRole('button', { name: /Sending via SFTP/ });
	let resume!: () => void;
	const gate = new Promise<void>((resolve) => {
		resume = resolve;
	});
	await page.route('**/send', async (route) => {
		await gate;
		await route.continue();
	});
	await page.getByRole('button', { name: 'Send via SFTP' }).click();
	try {
		await expect(pending).toBeDisabled();
	} finally {
		resume();
	}
	await expect(page.getByRole('alert')).toContainText('pnpm sftp:up');
	await page.reload();
	await page.getByRole('button', { name: 'Retry upload' }).click();
	await expect(page.getByText('Delivery attempts (2)')).toBeVisible();
	await page.getByRole('link', { name: 'Roster exports' }).click();
	await page.getByText('Delivery attempts (2)').click();
	await expect(page.locator('details li').filter({ hasText: /Failed .*UTC/ })).toHaveCount(2);
	await expect(page.getByRole('link', { name: 'Download ZIP' })).toBeVisible();
});
