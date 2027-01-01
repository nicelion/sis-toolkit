import { expect, test, type Page } from '@playwright/test';
import { districtLogin, saveDistrict } from './district-login';

export async function baseline(page: Page, name = 'Pine District ' + test.info().testId.slice(-8)) {
	const settings = await saveDistrict(page, name);
	const account = await districtLogin(page, settings);
	await page.goto(settings.split('?')[0] + '/exports');
	await page.getByRole('button', { name: 'Generate baseline' }).click();
	await page.getByRole('button', { name: 'Create complete Bulk export' }).click();
	await expect(page.getByRole('heading', { name: 'Export preview' })).toBeVisible();
	return account;
}

export async function arrivalDelta(page: Page) {
	await page.getByRole('link', { name: 'District settings' }).click();
	await page.getByRole('link', { name: 'Roster changes' }).click();
	await page.getByLabel('Effective date').fill('2026-10-01');
	await page.getByRole('checkbox', { name: 'Student arrivals' }).check();
	await page.getByLabel('Student arrival school').selectOption({ index: 1 });
	await page.getByLabel('Arrival grade').selectOption({ index: 1 });
	await page.getByLabel('Parents per arriving student').fill('0');
	await page.getByLabel('Student arrival count').fill('1');
	await page.getByRole('button', { name: 'Preview changes' }).click();
	await page.getByRole('button', { name: 'Save roster scenario' }).click();
	await expect(page.getByRole('heading', { name: 'Roster revision 2' })).toBeVisible();
	await page.getByRole('link', { name: 'Roster exports' }).click();
	await page.getByRole('button', { name: 'Create Delta export' }).click();
	await expect(page.getByRole('heading', { name: 'Export preview' })).toBeVisible();
}
