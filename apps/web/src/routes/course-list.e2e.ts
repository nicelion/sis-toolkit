import { expect, test } from '@playwright/test';

test('two schools reuse one district course and override it independently', async ({ page }) => {
	await page.goto('/');
	await page.getByRole('link', { name: 'New district' }).click();
	await page.getByLabel('District name').fill('Prairie Science');
	const schools = page.getByRole('button', { name: 'Schools', exact: true });
	await schools.click();
	for (const name of ['West', 'East']) {
		if (name === 'East') await page.getByRole('button', { name: 'Add school' }).click();
		await page.getByLabel('School name').last().fill(name);
		await page.getByLabel('Generation mode').last().selectOption('course');
		await page.getByLabel('School template').last().selectOption('high');
	}
	const open = async (name: string) => {
		if (await schools.isVisible()) await schools.click();
		await page.getByRole('button', { name: 'School details for ' + name }).click();
		await expect(page.getByRole('heading', { name: 'Course offerings' })).toBeVisible();
	};
	await open('West');
	await page.getByLabel('New district course').fill('Soil science');
	await page.getByRole('button', { name: 'Create district course' }).click();
	const save = async () => {
		await page.getByRole('button', { name: 'Save offerings' }).click();
		await expect(schools).toBeVisible();
	};
	const row = page.getByRole('group', { name: 'Soil science', exact: true });
	for (const name of ['West', 'East']) {
		if (name === 'East') await open(name);
		await page.getByRole('button', { name: 'Offer Soil science' }).click();
		await row.getByLabel('Sections', { exact: true }).fill('3');
		await save();
	}
	await open('West');
	await row.getByLabel('Course title').fill('Soil chemistry');
	await save();
	await open('West');
	await page.reload();
	await expect(page.getByRole('group', { name: 'Soil chemistry', exact: true })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Offer Soil science' })).toBeVisible();
	await save();
	await open('East');
	await expect(row.getByLabel('Sections', { exact: true })).toHaveValue('3');
	await page.getByText('Staffing and schedule', { exact: true }).click();
	await page.getByLabel('Scheduling level').selectOption('roster-only');
	await page.getByLabel('Block generation on warnings').fill('unqualified_teacher');
	await page.getByRole('button', { name: 'Add visiting student' }).click();
	await page.getByLabel('Visiting student position').fill('2');
	await page.getByLabel('Host offering').selectOption({ label: 'Soil science' });
	await save();
	await open('East');
	await page.getByText('Staffing and schedule', { exact: true }).click();
	await expect(page.getByLabel('Visiting student position')).toHaveValue('2');
	await expect(page.getByLabel('Host offering').locator('option:checked')).toHaveText(
		'Soil science'
	);
	await expect(page.getByLabel('Block generation on warnings')).toHaveValue('unqualified_teacher');
});

test('corrects mixed grade seats and reviews sections after bulk edits', async ({ page }) => {
	await page.goto('/');
	await page.getByRole('link', { name: 'New district' }).click();
	await page.getByLabel('District name').fill('Prairie Arts');
	await page.getByRole('button', { name: 'Schools', exact: true }).click();
	await page.getByLabel('School name').fill('North');
	await page.getByLabel('Generation mode').selectOption('course');
	await page.getByLabel('School template').selectOption('high');
	for (const g of [11, 12])
		await page.getByRole('checkbox', { name: 'Grade ' + g, exact: true }).uncheck();
	await page.getByRole('button', { name: 'School details for North' }).click();
	await expect(page.getByRole('button', { name: 'Add local course' })).toBeVisible();
	await page.getByRole('button', { name: 'Add local course' }).click();
	await page.getByLabel('Course title').last().fill('Studio');
	const row = page.getByRole('group', { name: 'Studio', exact: true });
	await row.getByLabel('Size rule').selectOption('exact');
	await row.getByLabel('Exact size').fill('25');
	await row.getByLabel('Population source for 09').check();
	await page.getByRole('button', { name: /Allocate all 25 seats/ }).click();
	await expect(row.getByLabel('Seats for 09')).toBeFocused();
	await row.getByLabel('Seats for 09').fill('20');
	await row.getByLabel('Seats for 10').fill('5');
	await expect(page.getByLabel('School totals')).toContainText('220 students');
	await row.getByText('Section detail').click();
	await expect(row).toContainText('Section 1 · 25 students');
	await page.getByLabel('Filter offerings').fill('Math');
	await page.getByRole('button', { name: 'Duplicate' }).first().click();
	await page.getByLabel('Bulk sections').fill('2');
	await page.getByRole('button', { name: 'Apply to 3 offerings' }).click();
	await expect(page.getByLabel('Sections', { exact: true })).toHaveCount(3);
	for (const field of await page.getByLabel('Sections', { exact: true }).all())
		await expect(field).toHaveValue('2');
	await page.getByRole('button', { name: 'Save offerings' }).click();
	await page.getByRole('button', { name: 'Schools', exact: true }).click();
	await expect(page.getByLabel('Students', { exact: true })).toHaveValue('220');
});

test('reopens a SCED offering and previews returning to the template', async ({ page }) => {
	await page.setViewportSize({ width: 375, height: 812 });
	await page.goto('/');
	await page.getByRole('link', { name: 'New district' }).click();
	await page.getByLabel('District name').fill('Prairie Heights');
	const schools = page.getByRole('button', { name: 'Schools', exact: true });
	await schools.click();
	await page.getByLabel('School name').fill('Central');
	await page.getByLabel('Generation mode').selectOption('course');
	await page.getByLabel('School template').selectOption('high');
	for (const g of [10, 11, 12])
		await page.getByRole('checkbox', { name: 'Grade ' + g, exact: true }).uncheck();
	const open = page.getByRole('button', { name: 'School details for Central' });
	await open.click();
	await page.getByLabel('SCED suggestions').fill('02052');
	await page.getByRole('button', { name: /02052/ }).click();
	const algebra = page.getByRole('group', { name: 'Algebra I', exact: true });
	await algebra.getByLabel('Requirement for 09').selectOption('required');
	await algebra.getByLabel('Sections', { exact: true }).fill('4');
	await algebra.getByLabel('Size rule').selectOption('target');
	await algebra.getByLabel('Population source for 09').check();
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
	const save = page.getByRole('button', { name: 'Save offerings' });
	await save.click();
	await schools.click();
	await open.click();
	await expect(algebra.getByLabel('Requirement for 09')).toHaveValue('required');
	await save.click();
	await schools.click();
	await expect(page.getByRole('button', { name: 'Preview template replacement' })).toBeVisible();
	await page.getByRole('button', { name: 'Preview template replacement' }).click();
	await expect(page.getByText('100 → 200 students')).toBeVisible();
	await page.getByRole('button', { name: 'Replace offerings' }).click();
	await open.click();
	await expect(page.getByLabel('School totals')).toContainText('200 students');
	await expect(algebra).toHaveCount(0);
});
