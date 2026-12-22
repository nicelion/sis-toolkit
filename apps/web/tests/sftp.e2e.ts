import { expect, test } from '@playwright/test';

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
