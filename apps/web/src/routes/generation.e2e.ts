import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { parseRoster } from '../../tests/parse-roster';

test('cancels then saves the reviewed roster and reopens it after a server restart', async ({
	page
}) => {
	test.setTimeout(60000);
	const dir = mkdtempSync(join(tmpdir(), 'baseline-'));
	function start() {
		return spawn(
			process.execPath,
			[
				'-e',
				`
import { preview } from 'vite';
const server=await preview({preview:{port:0,host:'127.0.0.1'}});
process.send(server.resolvedUrls.local[0]);
`
			],
			{
				stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
				env: {
					...process.env,
					ONEROSTER_SFTP_DIR: join(dir, 'sftp'),
					ONEROSTER_WEB_DB: join(dir, 'districts.sqlite')
				}
			}
		);
	}
	let server = start();
	async function stop() {
		const exited = once(server, 'exit');
		server.kill();
		await exited;
	}
	try {
		const [base] = (await once(server, 'message')) as [string];
		await page.goto(base);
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
		await page.getByRole('link', { name: 'Preview roster' }).click();
		await expect(page.getByLabel('Plan totals')).toContainText('184 students');
		await page.getByRole('link', { name: /Continue to exports/ }).click();
		await page.waitForURL(/review=/, { timeout: 3000 });
		const reviewed = new URL(page.url());
		const generate = page.getByRole('button', { name: 'Generate baseline' });
		await generate.click();
		await page.getByRole('button', { name: 'Cancel generation' }).click({ timeout: 4000 });
		await expect(page.getByText(/Generation canceled/)).toBeVisible();
		await page.reload();
		await expect(generate).toBeEnabled();
		expect(new URL(page.url()).searchParams.get('review')).toBe(
			reviewed.searchParams.get('review')
		);
		const stale = new URL(reviewed);
		stale.searchParams.set('review', 'old');
		await page.goto(stale.href);
		await generate.click();
		await expect(page.getByRole('alert')).toContainText('Preview the roster again');
		await page.goto(reviewed.href);
		await generate.click();
		await expect(page.getByLabel('Generation timing')).toContainText(
			/Generation .* ms.*Persistence .* ms/
		);
		const recipe = page.getByRole('link', { name: 'Download generation recipe' });
		const recipeUrl = await recipe.getAttribute('href');
		expect(
			(
				(await (await page.request.get(new URL(recipeUrl!, page.url()).href)).json()) as {
					revisionId: string;
				}
			).revisionId
		).toBe(reviewed.searchParams.get('review'));
		async function exportRoster() {
			await page.getByRole('button', { name: 'Create complete Bulk export' }).click();
			const href = await page.getByRole('link', { name: 'Download ZIP' }).getAttribute('href');
			const zip = await page.request.get(new URL(href!, page.url()).href);
			return parseRoster(await zip.body());
		}
		const before = await exportRoster();
		expect(before.roles.filter((r) => r.role === 'student')).toHaveLength(184);
		const school = before.orgs.find((org) => org.name === 'Elm Elementary')!;
		const sections = before.classes.filter((c) => c.schoolSourcedId === school.sourcedId);
		expect(sections).toHaveLength(24);
		const cohorts = sections.map((section) =>
			before.enrollments
				.filter((e) => e.classSourcedId === section.sourcedId && e.role === 'student')
				.map((e) => e.userSourcedId)
				.sort()
				.join(',')
		);
		expect(new Set(cohorts).size).toBe(4);
		await stop();
		server = start();
		const [restarted] = (await once(server, 'message')) as [string];
		await page.goto(new URL(reviewed.pathname, restarted).href);
		await expect(recipe).toBeVisible();
		expect(await exportRoster()).toEqual(before);
	} finally {
		await stop();
		rmSync(dir, { recursive: true, force: true });
	}
});
