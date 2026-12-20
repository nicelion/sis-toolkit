import { createOneRoster } from '@nicelion/oneroster';
import { parseRoster } from '../../tests/parse-roster';
import { expect, test } from '@playwright/test';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fixture from '../../../../packages/oneroster-generator/examples/sarah.json' with { type: 'json' };
import { defaultCalendar } from '../lib/district-profile';

test('reopens dated family changes and their exports', async ({ page }, info) => {
	const base = 'http://127.0.0.1:4182';
	async function start() {
		const server = spawn(
			process.execPath,
			[
				'node_modules/vite/bin/vite.js',
				'preview',
				'--host',
				'127.0.0.1',
				'--port',
				'4182',
				'--strictPort',
				'--bypass-lock'
			],
			{
				env: { ...process.env, ONEROSTER_WEB_DB: info.outputPath('family.sqlite') },
				stdio: ['ignore', 'pipe', 'inherit']
			}
		);
		const exited = once(server, 'exit');
		const ready = await Promise.race([
			once(server.stdout, 'data').then(() => true),
			exited.then(() => false)
		]);
		if (!ready) throw Error('The isolated preview server failed to start.');
		return async () => {
			server.kill();
			await exited;
		};
	}
	let stop = await start();
	try {
		const fields = new URLSearchParams({
			name: 'Lee District',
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
		await page.getByRole('link', { name: /Lee District/ }).click();
		await page.waitForURL('**/districts/*');
		const district = page.url();
		await page.goto(district + '/exports');
		await page.getByRole('button', { name: 'Generate baseline' }).click();
		await expect(page.getByRole('button', { name: 'Create complete Bulk export' })).toBeVisible();
		const family = district + '/families?revision=1&family=lee&person=sarah';
		await page.goto(family);
		const diagram = page.getByRole('region', { name: 'Relationship diagram' });
		await expect(diagram.getByRole('link', { name: /Sarah/ })).toHaveCount(5);
		await page.getByLabel('Effective date').fill('2026-09-01');
		await page.getByRole('button', { name: 'Preview sibling arrival' }).click();
		const preview = page.getByRole('region', { name: 'Scenario preview' });
		await expect(preview).toContainText('student · User');
		await expect(preview).toContainText(/Emma.*surname and contacts/);
		await page.getByRole('link', { name: 'Cancel' }).click();
		await expect(page.getByRole('link', { name: /Revision 2/ })).toHaveCount(0);
		await page.getByLabel('Effective date').fill('2026-09-01');
		await page.getByRole('button', { name: 'Preview sibling arrival' }).click();
		await page.getByRole('button', { name: 'Save roster scenario' }).click();
		await expect(page.getByRole('link', { name: 'Revision 2 · 2026-09-01' })).toHaveAttribute(
			'aria-current',
			'page'
		);

		const download = async (name: string) => {
			const selected = page.url();
			await page.getByRole('link', { name: /Roster exports/ }).click();
			await page.getByRole('button', { name }).click();
			await page.waitForURL(district + '/exports/*');
			const path = await page.getByRole('link', { name: 'Download ZIP' }).getAttribute('href');
			const url = new URL(path!, base).href;
			const bytes = await (await page.request.get(url)).body();
			expect(createOneRoster({ version: '1.2' }).validate(bytes).valid).toBe(true);
			const rows = parseRoster(bytes);
			await page.goto(selected);
			return { rows, url, bytes };
		};
		const second = await download('Create complete Bulk export');
		const before = second.rows.users.find((u) => u.sourcedId === 'sarah')!;
		expect(before.agentSourcedIds).toHaveLength(5);
		await page.getByLabel('Effective date').fill('2026-08-01');
		await page.getByRole('button', { name: 'Preview relationship change' }).click();
		await expect(page.getByRole('alert')).toContainText('on or after 2026-09-01');
		await page.getByLabel('Effective date').fill('2026-09-15');
		await page.getByRole('combobox', { name: 'Student' }).selectOption('noah');
		await page.getByRole('combobox', { name: 'Relationship' }).selectOption('aunt');
		await page.getByRole('button', { name: 'Preview relationship change' }).click();
		await expect(preview).toContainText('Sarah Lee');
		await expect(preview).toContainText('Noah');
		await expect(preview).toContainText('guardian · User sarah');
		await expect(preview).toContainText('relative · User sarah');
		await page.getByRole('button', { name: 'Save roster scenario' }).click();
		await expect(page.getByRole('link', { name: 'Revision 3 · 2026-09-15' })).toHaveAttribute(
			'aria-current',
			'page'
		);
		await stop();
		stop = await start();
		await page.reload();
		await expect(diagram).toContainText('Aunt');
		await expect(page.getByLabel('Member profile')).toContainText('2026-09-15');
		await page.getByRole('link', { name: /Revision 2/ }).click();
		await expect(diagram).toContainText('Legal Guardian');
		await expect(page.getByLabel('Effective date')).toHaveCount(0);
		expect(await (await page.request.get(second.url)).body()).toEqual(second.bytes);
		await page.getByRole('link', { name: /Revision 3/ }).click();
		await expect(diagram).toContainText('Aunt');
		const bulk = await download('Create complete Bulk export');
		const delta = await download('Create Delta export');
		const prior = second.rows.roles.find(
			(r) => r.userSourcedId === 'sarah' && r.role === 'guardian'
		)!;
		expect(prior.endDate).toBeFalsy();
		for (const { rows } of [bulk, delta]) {
			expect(rows.roles.find((r) => r.sourcedId === prior.sourcedId)?.endDate).toBe('2026-09-15');
			expect(
				rows.roles.find((r) => r.userSourcedId === 'sarah' && r.role === 'relative')?.beginDate
			).toBe('2026-09-15');
		}
		expect(delta.rows.roles.every((r) => r.status === 'active')).toBe(true);
		expect(delta.rows.roles).toHaveLength(2);
	} finally {
		await stop();
	}
});
