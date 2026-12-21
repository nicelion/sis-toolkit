import { readFile } from 'node:fs/promises';
import { parse } from 'csv-parse/sync';
import { expect, test } from '@playwright/test';

test('downloads all filtered rows without creating a revision or export', async ({ page }) => {
	await page.goto('/');
	await page.getByRole('link', { name: 'New district' }).click();
	await page.getByLabel('District name').fill('CSV District');
	await page.getByRole('button', { name: 'Schools', exact: true }).click();
	await page.getByLabel('School name').fill('Valley, "North"');
	await page.getByLabel('Students', { exact: true }).fill('80');
	await page.getByRole('button', { name: 'Save district' }).click();
	await page.getByRole('link', { name: /CSV District/ }).click();
	await page.waitForURL('**/districts/*');
	const district = page.url();
	await page.getByRole('link', { name: 'Generate baseline' }).click();
	await page.getByRole('button', { name: 'Generate baseline' }).click();
	await expect(page.getByText('Roster revision 1 (baseline)')).toBeVisible();
	await page.goto(district);
	await page.getByRole('link', { name: 'Valley, "North"' }).click();
	await expect(page.getByRole('heading', { name: 'Valley, "North"' })).toBeVisible();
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
	const visibleRows = () =>
		page
			.getByRole('row')
			.evaluateAll((rows) =>
				rows.slice(1).map((row) => Array.from(row.querySelectorAll('td'), (cell) => cell.innerText))
			);
	const first = await visibleRows();
	await page.getByRole('link', { name: 'Next' }).click();
	await expect(page.getByText('Page 2 of 2')).toBeVisible();
	const expected = first.concat(await visibleRows());
	const pending = page.waitForEvent('download');
	await page.getByRole('link', { name: 'Download CSV' }).click();
	const file = await pending;
	expect(file.suggestedFilename()).toMatch(/students.*\.csv$/);
	const rows = parse(await readFile(await file.path()));
	expect(rows).toEqual([['Name', 'Grade', 'Schools', 'Email', 'sourcedId'], ...expected]);
	await page.reload();
	await expect(page.getByLabel('Revision').getByRole('option')).toHaveCount(1);
	await page.getByRole('link', { name: 'Roster exports' }).click();
	await expect(page.getByRole('heading', { name: 'Roster exports' })).toBeVisible();
	await expect(page.getByRole('heading', { name: 'Export history' })).toHaveCount(0);
});
