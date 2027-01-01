import { expect, test } from '@playwright/test';

test('returns to a filtered student directory after opening a profile', async ({ page }) => {
	await page.goto('/');
	await page.getByRole('link', { name: 'New district' }).click();
	await page.getByLabel('District name').fill('River District');
	await page.getByRole('button', { name: 'Schools', exact: true }).click();
	await page.getByLabel('School name').fill('Valley');
	await page.getByLabel('Students', { exact: true }).fill('80');
	await page.getByRole('button', { name: 'Save district' }).click();
	await page.getByRole('link', { name: /River District/ }).click();
	await page.waitForURL('**/districts/*');
	const district = page.url();
	await page.getByRole('link', { name: 'Generate baseline' }).click();
	await page.getByRole('button', { name: 'Generate baseline' }).click();
	await expect(page.getByText('Roster revision 1 (baseline)')).toBeVisible();
	await page.goto(district);
	await page.getByRole('link', { name: 'Valley' }).click();
	await expect(page.getByRole('heading', { name: 'Valley' })).toBeVisible();
	await page.getByLabel('As of').fill('2026-09-05');
	await page.waitForURL(/asOf=2026-09-05/);
	await page.getByRole('link', { name: 'Students (80)' }).click();
	await page.getByLabel('Search students').fill('@');
	await page.getByRole('combobox', { name: 'Grade' }).selectOption('09');
	await page.getByLabel('Technical columns').check();
	await page.getByRole('button', { name: 'Apply' }).click();
	await expect(page.getByRole('columnheader', { name: 'sourcedId' })).toBeVisible();
	await page.getByRole('link', { name: 'Email', exact: true }).click();
	await expect(page.getByRole('columnheader', { name: 'Email' })).toHaveAttribute(
		'aria-sort',
		'ascending'
	);
	await page.getByRole('link', { name: 'Next' }).click();
	await expect(page.getByText('Page 2 of 2')).toBeVisible();
	const url = page.url();
	const first = page.getByRole('row').nth(1);
	const id = await first.getByRole('cell').last().innerText();
	await first.getByRole('link').first().click();
	await expect(page.getByText(id, { exact: true })).toBeVisible();
	await expect(page.getByRole('heading', { name: 'School memberships' })).toBeVisible();
	await page.goBack();
	await expect(page).toHaveURL(url);
	await expect(page.getByLabel('Search students')).toHaveValue('@');
	await expect(page.getByLabel('Technical columns')).toBeChecked();
	await expect(page.getByRole('combobox', { name: 'Grade' })).toHaveValue('09');
	await expect(page.getByLabel('Switch school')).toHaveValue(/.+/);
	await expect(page.getByLabel('Revision')).toHaveValue('1');
	await expect(page.getByLabel('As of')).toHaveValue('2026-09-05');
	await expect(first.getByRole('cell').last()).toHaveText(id);
});
