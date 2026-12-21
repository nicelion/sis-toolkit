import { readFile } from 'node:fs/promises';
import { parse } from 'csv-parse/sync';
import { expect, test } from '@playwright/test';
import { saveLeeDistrict } from '../../tests/lee-district';
import fixture from '../../../../packages/oneroster-generator/examples/sarah.json' with { type: 'json' };

test('follows a shared parent across a transfer and revisits the original schools', async ({
	page,
	baseURL
}) => {
	const explicit = structuredClone(fixture.families.explicit);
	explicit[0].relationships = explicit[0].relationships.slice(0, 2);
	await saveLeeDistrict(page, baseURL!, 'Shared contact district', explicit);
	await page.goto('/');
	await page.getByRole('link', { name: /Shared contact district/ }).click();
	await page.getByRole('link', { name: 'Generate baseline' }).click();
	await page.getByRole('button', { name: 'Generate baseline' }).click();
	await expect(page.getByText('Roster revision 1 (baseline)')).toBeVisible();
	await page.getByRole('link', { name: 'Dashboard' }).click();
	await page.getByRole('link', { name: 'Roster changes' }).click();
	await page.getByLabel('Effective date').fill('2026-10-01');
	await page.getByRole('checkbox', { name: 'School transfer' }).check();
	await page.getByLabel('Student transferring').selectOption('emma');
	await page.getByLabel('School to leave').selectOption({ label: 'Lincoln' });
	await page
		.getByRole('combobox', { name: 'Destination school', exact: true })
		.selectOption({ label: 'Washington' });
	await page
		.getByRole('group', { name: 'Destination classes (optional)' })
		.getByRole('checkbox')
		.first()
		.check();
	await page.getByRole('button', { name: 'Preview changes' }).click();
	await page.getByRole('button', { name: 'Save roster scenario' }).click();
	await expect(page.getByRole('heading', { name: 'Roster revision 2' })).toBeVisible();
	await page.getByRole('link', { name: 'Dashboard' }).click();
	const counts = page.getByRole('link', { name: 'Parents & Guardians (1)' });
	await expect(counts).toHaveCount(3);
	await page.getByRole('link', { name: /Washington/ }).click();
	await expect(page.getByRole('heading', { name: 'Washington' })).toBeVisible();
	await counts.click();
	await page.getByLabel(/Search parents/i).fill('slee@example.org');
	await page.getByRole('button', { name: 'Apply' }).click();
	await page.waitForURL(/q=slee/);
	await page.getByRole('link', { name: 'Sarah Lee' }).click();
	const children = page.getByRole('region', { name: 'Linked students' });
	await expect(children.getByRole('link').first()).toContainText('Emma');
	await expect(children).toContainText('Mother · Guardian');
	await children.getByRole('link').first().click();
	await expect(page.getByRole('link', { name: /Ethan/ })).toBeVisible();
	const schedule = page.getByRole('region', { name: 'District schedule' });
	const history = page.getByRole('region', { name: 'Enrollment history' });
	await expect(schedule).toContainText('Washington');
	await expect(history).toContainText(/Lincoln.*Ended.*2026-10-01/);
	await schedule
		.getByRole('link', { name: /Section ·/ })
		.first()
		.click();
	await expect(page.getByLabel('As of')).toHaveValue('2026-10-01');
	await expect(page.getByLabel('Revision')).toHaveValue('2');
	await expect(page.getByRole('row').getByRole('link', { name: /Emma/ })).toHaveAttribute(
		'href',
		/record=emma(&|$)/
	);
	await page.goBack();
	await expect(schedule).toContainText('Washington');
	await page.getByRole('link', { name: 'Sarah Lee' }).click();
	await page.getByRole('link', { name: 'Family lee' }).click();
	await expect(page.getByLabel('Member profile')).toContainText('Sarah Lee');
	await page.getByRole('link', { name: 'Dashboard' }).click();
	await expect(page.getByRole('heading', { name: 'School details' })).toBeVisible();
	await page.getByLabel('Switch school').selectOption({ label: 'Lincoln' });
	await page.getByRole('heading', { name: 'Lincoln' }).waitFor();
	await page.getByRole('link', { name: 'Enrollments', exact: true }).click();
	await page.getByLabel('Search enrollments').fill('emma');
	await page.getByLabel('Include ended').check();
	await page.getByRole('button', { name: 'Apply' }).click();
	await page.waitForURL(/q=emma/);
	const ended = page.getByRole('row').filter({ hasText: 'Ended' }).first();
	await expect(ended.getByRole('link', { name: /Emma/ })).toHaveAttribute(
		'href',
		/record=emma(&|$)/
	);
	const download = page.waitForEvent('download');
	await page.getByRole('link', { name: /Download CSV/ }).click();
	const rows = parse(await readFile(await (await download).path()), { columns: true });
	expect(rows[0]).toMatchObject({
		Person: expect.stringMatching(/Emma/),
		Status: 'Ended',
		School: 'Lincoln',
		End: '2026-10-01'
	});
	await ended.getByRole('link', { name: /Emma/ }).click();
	await expect(schedule).toContainText('Washington');
	const profile = page.url();
	await schedule
		.getByRole('link', { name: /Section ·/ })
		.first()
		.click();
	await expect(page.getByLabel('Switch school')).toHaveValue('school-2');
	const section = page.url();
	const assignments = page.getByRole('link', { name: /View .* assignments/ });
	const count = Number((await assignments.innerText()).split(' ')[1]);
	expect(count).toBeGreaterThan(0);
	await assignments.click();
	await page.waitForURL(/sectionId=/);
	await expect(page.locator('tbody tr')).toHaveCount(count);
	await expect(page.getByRole('link', { name: /Emma/ })).toBeVisible();
	await page.getByLabel('Switch school').selectOption('school-1');
	await page.waitForURL(/scope=school-1/);
	expect(new URL(page.url()).searchParams.has('sectionId')).toBe(false);
	await page.goBack();
	await expect(page.getByRole('link', { name: /Clear section filter/ })).toBeVisible();
	await page.goBack();
	await expect(page).toHaveURL(section);
	await expect(assignments).toBeVisible();
	await page.getByLabel('Switch school').selectOption('school-1');
	await page.waitForURL(/scope=school-1/);
	expect(new URL(page.url()).searchParams.has('record')).toBe(false);
	await page.goBack();
	await expect(assignments).toBeVisible();
	await page.goBack();
	await expect(page).toHaveURL(profile);
	await expect(schedule).toContainText('Washington');
	await page.getByLabel('Revision').selectOption('1');
	await expect(schedule).toContainText('Lincoln');
	await expect(history).not.toContainText('Washington');
	await expect(page.getByLabel('Revision').getByRole('option')).toHaveCount(2);
	await page.getByRole('link', { name: 'Dashboard' }).click();
	await expect(page.getByRole('heading', { name: 'School details' })).toBeVisible();
	await page.getByLabel('Switch school').selectOption({ label: 'Washington' });
	await expect(page.getByRole('link', { name: 'Parents & Guardians (0)' })).toBeVisible();
	await expect(page.getByRole('heading', { name: 'School details' })).toBeVisible();
	await page.getByLabel('Switch school').selectOption({ label: 'Lincoln' });
	await expect(counts).toHaveCount(1);
	await page.getByRole('link', { name: 'Roster exports' }).click();
	await expect(page.getByRole('heading', { name: 'Roster exports' })).toBeVisible();
	await expect(page.getByRole('heading', { name: 'Export history' })).toHaveCount(0);
});
