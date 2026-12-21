import { expect, test } from '@playwright/test';

async function start(page: import('@playwright/test').Page, district: string) {
	await page.goto('/');
	await page.getByRole('link', { name: 'New district' }).click();
	await page.getByLabel('District name').fill(district);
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
	await page.getByRole('button', { name: 'Add local course' }).click();
	await page.getByLabel('Course title').last().fill('Science, applied');
	await page.getByText('Configuration files').click();
	return open;
}
test('reviews CSV edits before saving and reports invalid rows', async ({ page }) => {
	const open = await start(page, 'Course Imports');
	const download = page.waitForEvent('download');
	await page.getByText('Export offerings CSV').click();
	const csv = await (
		await download
	)
		.createReadStream()
		.then((s) => s.toArray())
		.then((b) => Buffer.concat(b).toString());
	const upload = (text: string) =>
		page
			.getByLabel('Import offerings CSV')
			.setInputFiles({ name: 'edit.csv', mimeType: 'text/csv', buffer: Buffer.from(text) });
	await upload(csv + 'bad,row\n');
	await expect(page.getByRole('alert')).toContainText('Row 27');
	await upload(csv.replace('Science, applied', 'Science, advanced'));
	await expect(page.getByLabel('Import preview')).toContainText('Science, advanced');
	await page.getByText('Cancel import').click();
	await expect(page.getByLabel('Course title').last()).toHaveValue('Science, applied');
	await upload(csv.replace('Science, applied', 'Science, advanced'));
	await page.getByText('Use imported offerings').click();
	await page.getByRole('button', { name: 'Save offerings' }).click();
	await expect(page.getByRole('button', { name: 'Schools', exact: true })).toBeVisible();
	await open('West');
	await expect(page.getByLabel('Course title').last()).toHaveValue('Science, advanced');
});
test('duplicates a saved school template and applies edited JSON to two schools', async ({
	page
}) => {
	const open = await start(page, 'JSON District');
	await page.getByText('Staffing and schedule').click();
	await page.getByLabel('Maximum preparations').fill('9');
	await page.getByRole('button', { name: 'Edit teacher' }).click();
	await page.getByLabel('Qualified subjects').fill('Physics');
	const button = (name: string) => page.getByRole('button', { name, exact: true }).click();
	await page.getByLabel('New district course').fill('Field lab');
	await button('Create district course');
	await button('Offer Field lab');
	await page.getByLabel('Template name').fill('Science program');
	await button('Save school template');
	await button('Duplicate template');
	await expect(page.getByLabel('Saved template')).toHaveValue('Science program copy');
	await page.reload();
	await page.getByText('Configuration files').click();
	await page.getByLabel('Saved template').selectOption({ label: 'Science program copy' });
	const download = page.waitForEvent('download');
	await button('Export JSON');
	const json = await (
		await download
	)
		.createReadStream()
		.then((s) => s.toArray())
		.then((b) => Buffer.concat(b).toString());
	expect(json).not.toMatch(/sourcedId|overrides|West|Physics/);
	expect(JSON.parse(json)).toMatchObject({ planning: { teacherWorkload: { maxPreparations: 9 } } });
	const upload = (text: string) =>
		page.getByLabel('Import JSON').setInputFiles({
			name: 'edit.json',
			mimeType: 'application/json',
			buffer: Buffer.from(text)
		});
	await upload('{"overrides":[]}');
	await expect(page.getByRole('alert')).toBeVisible();
	await upload(
		json.replace('Science, applied', 'Earth science').replace('Field lab', 'Botany lab')
	);
	for (const name of ['West', 'East']) await page.getByLabel('Apply to ' + name).check();
	await page.getByLabel('Variation percent').fill('10');
	await button('Preview template');
	await expect(page.getByLabel('Template impact')).toContainText('Earth science');
	const impact = page.getByLabel('Template impact');
	await expect(impact).toContainText('Botany lab');
	const expected = await impact.innerText();
	await expect(impact).not.toContainText('800 students');
	await button('Cancel preview');
	await expect(page.getByLabel('Course title').last()).not.toHaveValue('Earth science');
	await button('Preview template');
	expect(await impact.innerText()).toEqual(expected);
	await button('Apply template');
	await expect(page.getByRole('button', { name: 'Schools', exact: true })).toBeVisible();
	for (const name of ['East', 'West']) {
		await open(name);
		await page.getByText('Staffing and schedule').click();
		await expect(page.getByLabel('Maximum preparations')).toHaveValue('9');
		await expect(page.getByRole('group', { name: 'Earth science', exact: true })).toBeVisible();
		await expect(page.getByRole('group', { name: 'Botany lab', exact: true })).toBeVisible();
		await button('Save offerings');
		await expect(page.getByRole('button', { name: 'Schools', exact: true })).toBeVisible();
	}
});

test('setup steps become actionable once navigation is ready', async ({ page }) => {
	let resume!: () => void;
	const ready = new Promise<void>((resolve) => (resume = resolve));
	await page.route('**/*.js', async (route) => {
		await ready;
		await route.continue();
	});
	await page.goto('/districts/new', { waitUntil: 'commit' });
	const schools = page.getByRole('button', { name: 'Schools', exact: true });
	try {
		await expect(schools).toBeDisabled();
	} finally {
		resume();
	}
	await schools.click();
	await expect(page.getByLabel('School name')).toBeVisible();
});
