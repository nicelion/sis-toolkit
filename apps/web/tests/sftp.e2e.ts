import { expect, test } from '@playwright/test';
import { saveDistrict } from './district-login';

test('check an offline SFTP server from home', async ({ page }) => {
	await page.goto('/');
	await page.getByRole('link', { name: 'SFTP Server' }).click();
	await expect(page.getByText(/Offline/)).toBeVisible();
	await expect(page.getByRole('link', { name: 'Open SFTPGo Admin' })).toHaveAttribute(
		'href',
		'http://127.0.0.1:8080/web/admin'
	);
	await page.getByRole('button', { name: 'Test connection' }).click();
	await expect(page.getByRole('status')).toContainText('pnpm sftp:up');
});

test('district saved offline keeps pending setup after a retry', async ({ page }) => {
	const settings = await saveDistrict(page, 'Forest District');
	await page.goto(settings);
	await expect(page.getByText('Pending setup')).toBeVisible();
	await page.goto('/sftp');
	const district = page.getByRole('listitem').filter({ hasText: 'Forest District' });
	await district.getByRole('button', { name: 'Retry setup' }).click();
	await expect(district).toContainText('Pending setup');
});
