import { expect, test } from '@playwright/test';

test('follow a potential conflict from school dashboard to both sections', async ({ page }) => {
	await page.goto('/districts/new');
	await page.getByLabel('District name').fill('Schedule checks');
	await page.getByLabel('Teachers', { exact: true }).fill('2');
	await page.getByLabel('School name').fill('River High');
	await page.getByLabel('Students', { exact: true }).fill('3');
	await page.getByRole('button', { name: 'School details for River High' }).click();
	for (const i of [6, 5, 4, 3])
		await page.getByRole('button', { name: 'Remove course ' + i }).click();
	await page.getByLabel('Class target').fill('2');
	await page.getByLabel('Courses per student').fill('2');
	await page.getByLabel('Periods per day').fill('1');
	await page.getByLabel('When student schedules conflict').selectOption('allow-conflicts');
	await page.getByRole('button', { name: 'Save course plan' }).click();
	await page.getByRole('link', { name: 'Roster exports' }).click();
	await page.getByRole('button', { name: 'Generate baseline' }).click();
	await expect(page.getByText('Roster revision 1 (baseline)')).toBeVisible();
	await page.getByRole('link', { name: 'Dashboard' }).click();
	const conflicts = page.getByRole('link', { name: 'Potential student schedule conflicts (3)' });
	await expect(conflicts).toBeVisible();
	await page.getByRole('link', { name: /River High/ }).click();
	await expect(page.getByRole('heading', { name: 'River High' })).toBeVisible();
	await page.getByLabel('As of').fill('2026-10-01');
	await expect(page).toHaveURL(/asOf=2026-10-01/);
	await conflicts.click();
	await expect(page.locator('tbody tr')).toHaveCount(3);
	await page.getByRole('cell').getByRole('link').first().click();
	const schedule = page.getByRole('region', { name: 'District schedule' });
	await expect(schedule.getByText('Potential schedule conflict', { exact: true })).toHaveCount(2);
	const links = schedule.getByRole('link', { name: /Section ·/ });
	await expect(links).toHaveCount(2);
	await links.first().click();
	await expect(page).toHaveURL(/directory=sections/);
	await expect(page.getByLabel('As of')).toHaveValue('2026-10-01');
	await expect(page.getByLabel('Revision')).toHaveValue('1');
	await expect(page.getByRole('heading', { name: 'River High' })).toBeVisible();
});
