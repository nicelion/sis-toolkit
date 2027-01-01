import { expect, test } from '@playwright/test';

test('reopens student and classroom populations together across setup views', async ({ page }) => {
	await page.goto('/');
	await page.getByRole('link', { name: 'New district' }).click();
	await page.getByLabel('District name').fill('Elm River');
	const schools = page.getByRole('button', { name: 'Schools', exact: true });
	await schools.click();
	await page.getByLabel('School name').fill('Elm High');
	await page.getByLabel('Students', { exact: true }).fill('84');
	await page.getByRole('button', { name: 'Add school' }).click();
	const second = page.getByRole('group', { name: 'School 2', exact: true });
	await second.getByLabel('School name').fill('Elm Elementary');
	await second.getByLabel('Generation mode').selectOption('course');
	await second.getByLabel('School template').selectOption('elementary');
	for (const name of ['Kindergarten', 'Grade 1', 'Grade 2', 'Grade 4', 'Grade 5'])
		await second.getByRole('checkbox', { name, exact: true }).uncheck();
	await page.getByRole('button', { name: 'Guided' }).click();
	await second.getByLabel('Classrooms per grade').fill('4');
	await second.getByLabel('Students per classroom').fill('25');
	await second.getByLabel('Related arts').fill('Music, PE');
	await page.getByRole('button', { name: 'Quick' }).click();
	await expect(second.getByLabel('Students', { exact: true })).toHaveValue('100');
	await expect(page.getByLabel('District preview')).toContainText('184');
	await page.getByRole('button', { name: 'Save district' }).click();
	await page.getByRole('link', { name: /Elm River/ }).click();
	await page.getByRole('link', { name: 'District settings' }).click();
	await expect(schools).toBeVisible();
	await page.reload();
	await schools.click();
	await page.getByRole('button', { name: 'Advanced', exact: true }).click();
	await expect(second.getByLabel('Related arts')).toHaveValue('Music, PE');
	await expect(second.getByLabel('Students', { exact: true })).toHaveValue('100');
	await expect(second.getByLabel('Classes', { exact: true })).toHaveValue('24');
	await expect(page.getByLabel('District preview')).toContainText('184');
});

test('previews inherited values and counts secondary course seats on narrow screens', async ({
	page
}) => {
	await page.setViewportSize({ width: 375, height: 812 });
	await page.goto('/');
	await page.getByRole('link', { name: 'New district' }).click();
	await page.getByLabel('District name').fill('Summit Heights Network');
	const schools = page.getByRole('button', { name: 'Schools', exact: true });
	await schools.click();
	await page.getByLabel('School name').fill('Summit');
	await page.getByLabel('Generation mode').selectOption('course');
	await page.getByLabel('School template').selectOption('high');
	for (const grade of [10, 11, 12])
		await page.getByRole('checkbox', { name: 'Grade ' + grade, exact: true }).uncheck();
	await page.getByRole('button', { name: 'Advanced', exact: true }).click();
	await page.getByLabel('Population source for grade 9').selectOption('Math');
	await page.getByLabel('Source sections for grade 9').fill('4');
	await page.getByLabel('Seats per section for grade 9').fill('25');
	const students = page.getByLabel('Students', { exact: true });
	await expect(students).toHaveValue('100');
	await page.getByRole('button', { name: 'Preview reset' }).click();
	await expect(page.getByText('100 → 200 students')).toBeVisible();
	await expect(students).toHaveValue('100');
	await page.getByRole('button', { name: 'Keep overrides' }).click();
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
	await page.getByRole('button', { name: 'Save district' }).click();
	await page.getByRole('link', { name: /Summit Heights Network/ }).click();
	await page.getByRole('link', { name: 'District settings' }).click();
	await schools.click();
	await expect(students).toHaveValue('100');
	await page.getByRole('button', { name: 'Advanced', exact: true }).click();
	await page.getByRole('button', { name: 'Preview reset' }).click();
	await page.getByRole('button', { name: 'Apply reset' }).click();
	await expect(students).toHaveValue('200');
	await expect(page.getByText('200 students · template')).toBeVisible();
});

test('student-driven overrides survive previewing the original roster sizes', async ({ page }) => {
	await page.goto('/');
	await page.getByRole('link', { name: 'New district' }).click();
	await page.getByRole('button', { name: 'Schools', exact: true }).click();
	const students = page.getByLabel('Students', { exact: true });
	await students.fill('64');
	await page.getByRole('button', { name: 'Guided' }).click();
	await page.getByRole('button', { name: 'Preview reset' }).click();
	await expect(page.getByText('64 → 100 students')).toBeVisible();
	await page.getByRole('button', { name: 'Keep overrides' }).click();
	await page.getByRole('button', { name: 'Advanced', exact: true }).click();
	await expect(students).toHaveValue('64');
	await expect(page.getByLabel('People and assignments')).toBeVisible();
});
