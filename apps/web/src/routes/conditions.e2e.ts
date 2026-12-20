import { expect, test } from '@playwright/test';
import { saveLeeDistrict } from '../../tests/lee-district';

test('dashboard findings keep the selected roster date and school', async ({ page, baseURL }) => {
	await saveLeeDistrict(page, baseURL!, 'Placement checks');
	await page.goto('/');
	await page.getByRole('link', { name: /Placement checks/ }).click();
	await page.getByRole('link', { name: 'Generate baseline' }).click();
	await page.getByRole('button', { name: 'Generate baseline' }).click();
	await expect(page.getByText('Roster revision 1 (baseline)')).toBeVisible();
	await page.getByRole('link', { name: 'Dashboard' }).click();
	await expect(
		page.getByRole('link', { name: 'Students without active classes (0)' })
	).toBeVisible();
	await page.getByRole('link', { name: /Lincoln/ }).click();
	await expect(page.getByRole('heading', { name: 'Lincoln' })).toBeVisible();
	await page.getByLabel('As of').fill('2026-12-21');
	await expect(
		page.getByRole('link', { name: 'Teachers without active sections (1)' })
	).toBeVisible();
	await page.getByRole('link', { name: 'Students without known parents or guardians (1)' }).click();
	await expect(page.getByRole('combobox', { name: 'Condition' })).toHaveValue(
		'Students without known parents or guardians'
	);
	await expect(page.getByRole('heading', { name: 'Lincoln' })).toBeVisible();
	await expect(page.getByLabel('As of')).toHaveValue('2026-12-21');
	await expect(page.getByLabel('Revision')).toHaveValue('1');
	await expect(page.getByRole('cell').getByRole('link', { name: /Mia/ })).toBeVisible();
	await page
		.getByRole('combobox', { name: 'Condition' })
		.selectOption('Students without active classes');
	await page.getByRole('button', { name: 'Apply' }).click();
	await expect(page.locator('tbody tr')).toHaveCount(4);
});
