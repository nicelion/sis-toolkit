import { expect, test } from '@playwright/test';
import fixture from '../../../../packages/oneroster-generator/examples/sarah.json' with { type: 'json' };
import { defaultCalendar } from '../lib/district-profile';

test('finds a teacher and follows a family role to another school', async ({ page, baseURL }) => {
	const base = baseURL!;
	const fields = new URLSearchParams({
		name: 'Staff District',
		seed: '58',
		familyMode: 'realistic',
		familyPreset: 'realistic',
		familyOverrides: JSON.stringify({ explicit: fixture.families.explicit })
	});
	const { terms, ...year } = defaultCalendar;
	for (const [key, value] of Object.entries(year)) fields.set('calendar.' + key, value);
	fields.set('calendar.termTitle', terms[0].title);
	fields.set('calendar.termStartDate', terms[0].startDate);
	fields.set('calendar.termEndDate', terms[0].endDate);
	for (const [index, school] of fixture.schools.entries()) {
		fields.append('school', String(index));
		const prefix = 'school.' + index + '.';
		fields.set(prefix + 'name', school.name);
		fields.set(prefix + 'grade', '03');
		fields.set(prefix + 'studentsPerSchool', String(school.counts.students));
		fields.set(prefix + 'teachersPerSchool', '1');
		fields.set(prefix + 'adminsPerSchool', '0');
		fields.set(prefix + 'parentsPerStudent', '2');
		if (school.overrides) fields.set(prefix + 'overrides', JSON.stringify(school.overrides));
	}
	const saved = await page.request.post(base + '/districts/new?/save', {
		headers: { origin: base, 'content-type': 'application/x-www-form-urlencoded' },
		data: fields.toString()
	});
	await expect(saved).toBeOK();
	await page.goto(base);
	await page.getByRole('link', { name: /Staff District/ }).click();
	await page.waitForURL('**/districts/*');
	const district = page.url();
	await page.goto(district + '/exports');
	await page.getByRole('button', { name: 'Generate baseline' }).click();
	await expect(page.getByRole('button', { name: 'Create complete Bulk export' })).toBeVisible();

	await page.goto(district);
	await page.getByRole('link', { name: 'Staff (2)', exact: true }).click();
	await page.getByLabel('Search staff').fill('slee@example.org');
	await page.getByRole('button', { name: 'Apply' }).click();
	await expect(page.getByRole('row')).toHaveCount(2);
	await page.getByRole('link', { name: 'Sarah Lee' }).click();
	await expect(page.getByRole('heading', { name: 'Staff roles' })).toBeVisible();
	await expect(page.getByText('Teacher · primary')).toBeVisible();
	const date = await page.getByLabel('As of').inputValue();
	await page.getByRole('link', { name: 'Washington', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'Washington' })).toBeVisible();
	await expect(page.getByLabel('As of')).toHaveValue(date);
	await expect(page.getByLabel('Revision')).toHaveValue('1');
	await expect(page.getByRole('link', { name: 'Staff (1)' })).toBeVisible();
});
