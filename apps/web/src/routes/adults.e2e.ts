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
	await page.getByRole('link', { name: 'Sarah Lee' }).click();
	await page.getByRole('link', { name: 'Family lee' }).click();
	await expect(page.getByLabel('Member profile')).toContainText('Sarah Lee');
	await page.getByRole('link', { name: 'Dashboard' }).click();
	await page.getByLabel('Revision').selectOption('1');
	await expect(page.getByRole('link', { name: 'Parents & Guardians (0)' })).toBeVisible();
	await page.getByLabel('Switch school').selectOption({ label: 'Lincoln' });
	await expect(counts).toHaveCount(1);
});
