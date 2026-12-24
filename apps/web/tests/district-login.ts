import { expect, type Page } from '@playwright/test';

export async function saveDistrict(page: Page, name: string, mode?: 'external') {
	await page.goto('/');
	const links = page
		.getByRole('list', { name: 'Saved districts' })
		.getByRole('link')
		.filter({ hasText: name });
	const before = await links.evaluateAll((elements) => elements.map((e) => e.getAttribute('href')));
	await page.goto('/districts/new');
	if (mode) await page.getByLabel('SFTP account mode').selectOption(mode);
	await page.getByLabel('District name').fill(name);
	await page.getByRole('button', { name: 'Schools', exact: true }).click();
	await page.getByLabel('School name').fill('Oak School');
	await page.getByRole('button', { name: 'Save district' }).click();
	await expect(page.getByRole('heading', { name: 'New district' })).toHaveCount(0);
	await page.waitForURL('/');
	const url = (
		await links.evaluateAll((elements) => elements.map((e) => e.getAttribute('href')))
	).find((href) => !before.includes(href));
	expect(url).toBeTruthy();
	return url + '?settings';
}

export async function districtLogin(page: Page, settings: string) {
	await page.goto(settings);
	await expect(page.getByText('Ready', { exact: true })).toBeVisible();
	await page.getByRole('button', { name: 'Reveal password' }).click();
	const input = page.getByLabel('SFTP password');
	await expect(input).toHaveAttribute('type', 'text');
	const username = await page
		.locator('code')
		.filter({ hasText: /^district-/ })
		.innerText();
	return { username, password: await input.inputValue() };
}
