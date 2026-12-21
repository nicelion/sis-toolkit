import { expect, test } from '@playwright/test';

test('opens overcapacity sections from the school dashboard with the same revision and date', async ({
	page
}) => {
	await page.goto('/');
	await page.getByRole('link', { name: 'New district' }).click();
	await page.getByLabel('District name').fill('Bay Schools');
	await page.getByRole('button', { name: 'Schools', exact: true }).click();
	await page.getByLabel('School name').fill('Harbor');
	await page.getByLabel('Students', { exact: true }).fill('4');
	await page.getByRole('button', { name: 'School details for Harbor' }).click();
	for (const i of [6, 5, 4, 3, 2]) {
		await page.getByRole('button', { name: 'Remove course ' + i }).click();
	}
	await page.getByLabel('Class target').fill('1');
	await page.getByLabel('Courses per student').fill('1');
	await page.getByLabel('Maximum class size').fill('3');
	await page.getByLabel('When classes fill up').selectOption('overfill');
	await page.getByRole('button', { name: 'Save course plan' }).click();
	await page.getByRole('link', { name: 'Roster exports' }).click();
	await page.getByRole('button', { name: 'Generate baseline' }).click();
	await expect(page.getByText('Roster revision 1 (baseline)')).toBeVisible();
	await page.goto(new URL(page.url()).pathname.replace('/exports', ''));
	const overcapacity = page.getByRole('link', { name: /Overcapacity.*1/ });
	await expect(overcapacity).toBeVisible();
	await page.getByRole('link', { name: 'Harbor' }).click();
	await expect(page.getByRole('heading', { name: 'Harbor' })).toBeVisible();
	await page.getByLabel('As of').fill('2026-09-05');
	await page.waitForURL(/asOf=2026-09-05/);
	const scope = new URL(page.url()).searchParams.get('scope');
	await overcapacity.click();
	await expect(page.getByRole('heading', { name: 'Sections', exact: true })).toBeVisible();
	await expect(page.getByRole('cell', { name: '4', exact: true })).toBeVisible();
	expect(Object.fromEntries(new URL(page.url()).searchParams)).toMatchObject({
		scope,
		revision: '1',
		asOf: '2026-09-05',
		condition: 'overcapacity'
	});
});
