import { expect, test } from '@playwright/test';

test('reviews one plan across views and preserves a locked schedule through a reroll', async ({
	page
}) => {
	await page.goto('/');
	await page.getByRole('link', { name: 'New district' }).click();
	await page.getByLabel('District name').fill('Lakeside Preview');
	await page.getByRole('button', { name: 'Schools', exact: true }).click();
	await page.getByLabel('School name').fill('Vista');
	await page.getByLabel('Students', { exact: true }).fill('80');
	await page.getByRole('button', { name: 'Save district' }).click();
	await page.getByRole('link', { name: /Lakeside Preview/ }).click();
	await page.getByRole('link', { name: 'Preview roster' }).click();
	await expect(page.getByLabel('Plan totals')).toContainText('80 students');
	for (const name of ['Courses', 'Staffing', 'Timetable', 'Students']) {
		await page.getByRole('button', { name, exact: true }).click();
		await expect(page.getByRole('row').nth(1)).toBeVisible();
	}
	const student = page.getByRole('row').nth(1);
	const placements = await student.getByRole('cell').nth(1).innerText();
	const other = await page.locator('tbody td:nth-child(3)').allTextContents();
	const names = await page.getByText(/^Names seed/).innerText();
	await student.getByLabel('Lock student 1').check();
	await page.getByLabel('Reroll only').selectOption('placements');
	await page.getByRole('button', { name: 'Save reroll' }).click();
	await expect(page.getByRole('status')).toContainText('Saved');
	await page.reload();
	await page.getByRole('button', { name: 'Students', exact: true }).click();
	await expect(student).toContainText('Locked');
	await expect(student.getByRole('cell').nth(1)).toHaveText(placements);
	await expect(page.getByText(/^Names seed/)).toHaveText(names);
	expect(await page.locator('tbody td:nth-child(3)').allTextContents()).not.toEqual(other);
	await student.getByRole('button', { name: 'Unlock' }).click();
	await expect(student.getByLabel('Lock student 1')).toBeVisible();
	await page.setViewportSize({ width: 375, height: 812 });
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});

test('previews five more Biology seats before accepting a change', async ({ page }) => {
	await page.goto('/');
	await page.getByRole('link', { name: 'New district' }).click();
	await page.getByLabel('District name').fill('Life Sciences');
	await page.getByRole('button', { name: 'Schools', exact: true }).click();
	await page.getByLabel('School name').fill('Academy');
	await page.getByLabel('Generation mode').selectOption('course');
	await page.getByLabel('School template').selectOption('high');
	for (const grade of [10, 11, 12])
		await page.getByRole('checkbox', { name: 'Grade ' + grade, exact: true }).uncheck();
	await page.getByRole('button', { name: 'School details for Academy' }).click();
	const source = page.getByRole('group', { name: /Math.*09/ }).first();
	await source.getByLabel('Sections', { exact: true }).fill('5');
	await source.getByLabel('Size rule').selectOption('exact');
	await source.getByLabel('Exact size').fill('25');
	await source.getByLabel('Population source for 09').check();
	await page.getByText('Staffing and schedule', { exact: true }).click();
	await page.getByLabel('Scheduling level').selectOption('roster-only');
	await page.getByLabel('Maximum class size').fill('30');
	await page.getByLabel('Class capacity').selectOption('error');
	await page.getByRole('button', { name: 'Add local course' }).click();
	await page.getByLabel('Course title').last().fill('Biology');
	const bio = page.getByRole('group', { name: 'Biology', exact: true });
	await bio.getByLabel('Requirement for 09').selectOption('required');
	const sections = bio.getByLabel('Sections', { exact: true });
	await sections.fill('4');
	await page
		.getByRole('button', { name: /Biology needs 125 seats but has 120, short by 5/ })
		.click();
	await expect(sections).toBeFocused();
	await page.getByRole('button', { name: 'Preview 5 sections' }).click();
	await expect(page.getByLabel('Proposed plan')).toContainText('125 students');
	await expect(sections).toHaveValue('4');
	await page.getByRole('button', { name: 'Apply 5 sections' }).click();
	await expect(sections).toHaveValue('5');
	await bio.getByLabel('Size rule').selectOption('target');
	await bio.getByLabel('Target size').fill('26');
	await expect(page.getByLabel('School totals')).toContainText('125 students');
	await page.getByRole('button', { name: 'Save offerings' }).click();
	await page.getByRole('link', { name: 'Dashboard' }).click();
	await page.getByRole('link', { name: 'Preview roster' }).click();
	await page.getByRole('button', { name: 'Courses', exact: true }).click();
	await expect(page.getByRole('row', { name: /Biology/ })).toContainText('25 · 25 · 25 · 25 · 25');
	await page.getByRole('button', { name: 'Students', exact: true }).click();
	await page.getByRole('row').nth(1).getByLabel('Lock student 1').check();
	await page.getByLabel('Reroll only').selectOption('placements');
	await page.getByRole('button', { name: 'Save reroll' }).click();
	await expect(page.getByRole('status')).toContainText('Saved');
	await expect(page.getByText('Unchecked', { exact: true })).toBeVisible();
	await page.getByRole('link', { name: /Edit schools.*classSize/ }).click();
	await expect(bio.getByLabel('Size rule')).toBeFocused();
	await page.goBack();
	await page.getByRole('link', { name: /Edit schools.*\]$/ }).click();
	await expect(page.getByLabel('Scheduling level')).toBeFocused();
	await bio.getByRole('button', { name: 'Remove', exact: true }).click();
	await page.getByRole('button', { name: 'Add local course' }).click();
	await page.getByLabel('Course title').last().fill('Physics');
	await page.getByLabel('Sections', { exact: true }).last().fill('5');
	await page.getByRole('button', { name: 'Save offerings' }).click();
	await expect(page.getByRole('alert')).toContainText('missing settings');
});
