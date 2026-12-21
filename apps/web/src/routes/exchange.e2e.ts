import { createOneRoster } from '@nicelion/oneroster';
import { expect, test } from '@playwright/test';
import { parseRoster } from '../../tests/parse-roster';

test('compares saved representations of one reviewed roster', async ({ page }) => {
	await page.goto('/');
	await page.getByRole('link', { name: 'New district' }).click();
	await page.getByLabel('District name').fill('Larch River');
	await page.getByRole('button', { name: 'Schools', exact: true }).click();
	await page.getByLabel('School name').fill('Larch High');
	await page.getByRole('button', { name: 'Add school' }).click();
	await page.getByLabel('School name').nth(1).fill('Larch Middle');
	await page.getByRole('button', { name: 'Save district' }).click();
	await page.getByRole('link', { name: /Larch River/ }).click();
	await page.getByRole('link', { name: 'Preview roster' }).click();
	await page.getByRole('link', { name: /Continue to exports/ }).click();
	await page.getByRole('button', { name: 'Generate baseline' }).click();
	await page.getByRole('link', { name: 'Exchange profiles' }).click();
	await page.getByLabel('Profile name').fill('Registrar');
	await page.getByLabel('Period labels').fill('1=Morning');
	await page.getByLabel('Organization roles').fill('siteAdministrator=principal');
	await page.getByLabel('Enrollment roles').fill('teacher=proctor');
	await page.getByRole('button', { name: 'Save profile and ZIP' }).click();
	async function download(name: string) {
		const href = await page.getByRole('link', { name: 'Download ' + name }).getAttribute('href');
		return (await page.request.get(href!)).body();
	}
	const first = await download('Registrar');
	expect(parseRoster(first).classes.some((c) => c.periods?.includes('Morning'))).toBe(true);
	expect(parseRoster(first).roles.some((r) => r.role === 'principal')).toBe(true);
	expect(parseRoster(first).enrollments.some((e) => e.role === 'proctor')).toBe(true);
	expect(parseRoster(first).orgs.filter((org) => org.type === 'school')).toHaveLength(2);
	await page.getByLabel('Profile name').fill('Minimal');
	await page.getByLabel('Include dates').uncheck();
	await page.getByRole('button', { name: 'Save profile and ZIP' }).click();
	const second = parseRoster(await download('Minimal'));
	expect(second.users).toEqual(parseRoster(first).users);
	expect(second.roles[0].beginDate).toBeUndefined();
	await page.goto('/');
	await page.getByRole('link', { name: /Larch River/ }).click();
	await page
		.getByRole('link', { name: /Students \(/ })
		.first()
		.click();
	await page.getByRole('row').nth(1).getByRole('link').first().click();
	await page.getByRole('link', { name: 'Inspect exchange' }).click();
	expect((await download('Registrar')).equals(first)).toBe(true);
	const userId = new URL(page.url()).searchParams.get('person');
	const role = parseRoster(first).roles.find((row) => row.userSourcedId === userId)!;
	const registrar = page.getByRole('region', { name: 'Registrar' });
	const minimal = page.getByRole('region', { name: 'Minimal' });
	await expect(registrar).toContainText(role.beginDate!);
	await expect(minimal).toContainText('Omitted beginDate, endDate');
	await expect(minimal).toContainText(role.sourcedId);
	await page.goto('/');
	await page.getByRole('link', { name: /Larch River/ }).click();
	await page
		.getByRole('link', { name: /Sections \(/ })
		.first()
		.click();
	await page.getByRole('row').nth(1).getByRole('link').first().click();
	await page.getByRole('link', { name: 'Inspect exchange' }).click();
	const binding = createOneRoster({ version: '1.2' });
	const parsed = binding.parse(first, { includeCsv: true });
	if (!parsed.valid) throw new Error(JSON.stringify(parsed.diagnostics));
	expect(binding.validate(parsed.data).valid).toBe(true);
	const classes = parsed.data.csv!.find((file) => file.name === 'classes.csv')!;
	const section = registrar.locator('dl').first();
	await expect(section.locator('dt')).toHaveText(classes.headers);
	const values = await section.locator('dd').allTextContents();
	expect(classes.rows).toContainEqual(values);
	const course = values[classes.headers.indexOf('courseSourcedId')];
	await section.getByRole('link', { name: course, exact: true }).click();
	await expect(page).toHaveURL(/file=courses.csv/);
	await expect(page.getByRole('cell', { name: course, exact: true })).toBeVisible();
});
