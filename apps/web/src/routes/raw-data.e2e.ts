import { expect, test } from '@playwright/test';
import { saveLeeDistrict } from '../../tests/lee-district';

test('inspects saved records without creating a revision or export', async ({
	page,
	baseURL,
	context
}) => {
	await context.grantPermissions(['clipboard-read', 'clipboard-write']);
	await saveLeeDistrict(page, baseURL!, 'Inspection district');
	await page.goto('/');
	await page.getByRole('link', { name: /Inspection district/ }).click();
	await page.getByRole('link', { name: 'Generate baseline' }).click();
	await page.getByRole('button', { name: 'Generate baseline' }).click();
	await expect(page.getByText('Roster revision 1 (baseline)')).toBeVisible();
	await page.getByRole('link', { name: 'Dashboard' }).click();
	await page.getByRole('link', { name: /Lincoln/ }).click();
	const raw = page.getByRole('tab', { name: 'Raw data' });
	await raw.click();
	await expect(page.getByRole('heading', { name: /orgs.csv/ })).toBeVisible();
	await page.getByRole('tab', { name: 'Details' }).click();
	await expect(page.getByRole('heading', { name: 'School details' })).toBeVisible();
	for (const label of ['Students', 'Parents & Guardians', 'Staff']) {
		await page.getByRole('link', { name: label, exact: true }).click();
		await page.getByRole('row').nth(1).getByRole('link').first().click();
		await raw.click();
		await expect(page.getByRole('heading', { name: /users.csv/ })).toBeVisible();
		await expect(page.getByRole('heading', { name: /roles.csv/ }).first()).toBeVisible();
		const id = new URL(page.url()).searchParams.get('record');
		await page.getByRole('button', { name: 'Copy sourcedId', exact: true }).first().click();
		await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(id);
	}
	for (const [label, file] of [
		['Courses', 'courses.csv'],
		['Sections', 'classes.csv'],
		['Enrollments', 'enrollments.csv']
	]) {
		await page.getByRole('link', { name: label, exact: true }).click();
		await page.getByRole('row').nth(1).getByRole('link').first().click();
		await raw.click();
		await expect(page.getByRole('heading', { name: new RegExp(file) })).toBeVisible();
	}
	await expect(page.getByLabel('Revision').getByRole('option')).toHaveCount(1);
	await page.getByRole('link', { name: 'Roster exports' }).click();
	await expect(page.getByText('Roster revision 1 (baseline)')).toBeVisible();
	await expect(page.getByRole('heading', { name: 'Export history' })).toHaveCount(0);
});
