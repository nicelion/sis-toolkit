import { expect, test } from '@playwright/test';

test('preserves rotating specialists and independent classes and checks core sharing', async ({
	page
}) => {
	await page.goto('/');
	await page.getByRole('link', { name: 'New district' }).click();
	await page.getByLabel('District name').fill('Briar Ridge');
	const schools = page.getByRole('button', { name: 'Schools', exact: true });
	await schools.click();
	for (const [name, template, skip] of [
		['Oak', 'elementary', ['KG', '01', '02', '04', '05']],
		['Pine', 'middle', ['06', '08']]
	] as const) {
		if (name === 'Pine') await page.getByRole('button', { name: 'Add school' }).click();
		await page.getByLabel('School name').last().fill(name);
		await page.getByLabel('Generation mode').last().selectOption('course');
		await page.getByLabel('School template').last().selectOption(template);
		for (const grade of skip)
			await page
				.getByRole('checkbox', {
					name: grade === 'KG' ? 'Kindergarten' : 'Grade ' + Number(grade),
					exact: true
				})
				.last()
				.uncheck();
	}
	const open = async (name: string) => {
		if (await schools.isVisible()) await schools.click();
		await page.getByRole('button', { name: 'School details for ' + name }).click();
		await page.getByText('Staffing and schedule', { exact: true }).click();
	};
	const save = async () => {
		await page.getByRole('button', { name: 'Save offerings' }).click();
		await expect(schools).toBeVisible();
	};
	await open('Oak');
	await page.getByLabel('Scheduling level').selectOption('periods');
	await page.getByLabel('Periods per day', { exact: true }).fill('8');
	await page.getByRole('button', { name: 'Check district schedule' }).click();
	await expect(page.getByLabel('Schedule results')).toContainText('5 teachers');
	await page.getByRole('button', { name: 'Set up bells' }).click();
	await page.getByLabel('Rotation days').fill('A, B');
	await page.getByLabel('Maximum preparations').fill('5');
	await page.getByRole('button', { name: 'Edit teacher' }).click();
	await page.getByLabel('Qualified subjects').fill('Math, History, Science, Reading');
	await page.getByRole('button', { name: 'Assign responsibility' }).click();
	const specialist = page.getByRole('group', { name: 'Art 03', exact: true });
	await specialist.getByText('Grouping and meetings').click();
	await specialist.getByLabel('Meeting cycle days').fill('A');
	await save();
	await open('Pine');
	await page.getByLabel('Staffing mode').selectOption('explicit');
	await page.getByLabel('Teacher count').fill('18');
	await save();
	await open('Oak');
	await expect(page.getByLabel('Rotation days')).toHaveValue('A, B');
	await expect(page.getByLabel('Maximum preparations')).toHaveValue('5');
	await expect(page.getByLabel('Qualified subjects')).toHaveValue(
		'Math, History, Science, Reading'
	);
	await expect(page.getByLabel('Scheduling level')).toHaveValue('periods');
	const art = page.getByRole('group', { name: 'Art 03', exact: true });
	await art.getByText('Grouping and meetings').click();
	await expect(art.getByRole('combobox', { name: 'Grouping', exact: true })).toHaveValue('keep');
	await page.getByRole('button', { name: 'Share teacher' }).click();
	await page.getByRole('button', { name: 'Check district schedule' }).click();
	await expect(page.getByLabel('Schedule results')).toContainText('Keep core teaching');
	await page.getByRole('button', { name: 'Remove sharing' }).click();
	await save();
	await open('Pine');
	await expect(page.getByLabel('Teacher count')).toHaveValue('18');
	const math = page.getByRole('group', { name: 'Math 07', exact: true });
	await math.getByText('Grouping and meetings').click();
	await expect(math.getByRole('combobox', { name: 'Grouping', exact: true })).toHaveValue(
		'independent'
	);
});

test('reopens course loads, a program and a pinned student schedule', async ({ page }) => {
	await page.goto('/');
	await page.getByRole('link', { name: 'New district' }).click();
	await page.getByLabel('District name').fill('Orchard');
	const schools = page.getByRole('button', { name: 'Schools', exact: true });
	await schools.click();
	await page.getByLabel('School name').fill('Grove');
	await page.getByLabel('Generation mode').selectOption('course');
	await page.getByLabel('School template').selectOption('middle');
	for (const grade of [6, 8])
		await page.getByRole('checkbox', { name: 'Grade ' + grade, exact: true }).uncheck();
	const open = async () => {
		await page.getByRole('button', { name: 'School details for Grove' }).click();
		await page.getByText('Student programs and placements').click();
		await page
			.getByRole('group', { name: 'Math 07', exact: true })
			.getByText('Grouping and meetings')
			.click();
	};
	await open();
	await page.getByLabel('Set course load for 07').check();
	await page.getByLabel('Target courses').fill('1');
	await page.getByRole('button', { name: 'Add program' }).click();
	await page.getByLabel('Student indexes').fill('1, 2');
	await page.getByRole('button', { name: 'Pin schedule' }).click();
	await page.getByRole('spinbutton', { name: 'Grade weight 07' }).fill('2');
	await page.getByRole('button', { name: 'Save offerings' }).click();
	await schools.click();
	await open();
	await expect(page.getByLabel('Target courses')).toHaveValue('1');
	await expect(page.getByLabel('Student indexes')).toHaveValue('1, 2');
	await expect(page.getByLabel('Pinned student')).toHaveValue('0');
	await expect(page.getByRole('spinbutton', { name: 'Grade weight 07' })).toHaveValue('2');
});
