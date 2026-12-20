import { generateBaseline, type DistrictConfig } from '@nicelion/oneroster-generator';
import { expect, test } from 'vitest';
import sarah from '../../../../../packages/oneroster-generator/examples/sarah.json';
import { requireResult } from './district-roster';
import { rosterRows } from '#lib/roster.js';
import { browseRoster } from './roster-browser';

test('opens the saved schools on the first term start for an undated baseline', () => {
	const roster = structuredClone(
		rosterRows(requireResult(generateBaseline(sarah as DistrictConfig)).roster)
	);
	roster.academicSessions.find((row) => row.type === 'term')!.startDate = '2025-08-21';
	const overview = browseRoster(roster, new URLSearchParams());
	expect(overview.asOf).toBe('2025-08-21');
	expect(overview.schools.map((row) => [row.sourcedId, row.name])).toEqual([
		['lincoln', 'Lincoln'],
		['washington', 'Washington']
	]);
});

test('opens a dated revision on its effective date unless another date is requested', () => {
	const roster = rosterRows(requireResult(generateBaseline(sarah as DistrictConfig)).roster);
	expect(browseRoster(roster, new URLSearchParams(), '2025-09-17').asOf).toBe('2025-09-17');
	const selected = browseRoster(
		roster,
		new URLSearchParams('asOf=2025-09-01&scope=lincoln'),
		'2025-09-17'
	);
	expect(selected.asOf).toBe('2025-09-01');
	expect(selected.school?.name).toBe('Lincoln');
});

test('counts students by identity and dated school roles without class enrollments', () => {
	const roster = rosterRows(requireResult(generateBaseline(sarah as DistrictConfig)).roster);
	const student = {
		...roster.roles.find((row) => row.role === 'student')!,
		beginDate: '2025-08-01'
	};
	const user = roster.users.find((row) => row.sourcedId === student.userSourcedId)!;
	roster.users = [user, { ...user, sourcedId: 'second' }];
	roster.enrollments = [];
	roster.roles = [
		{ ...student, orgSourcedId: 'lincoln', endDate: '2025-10-01' },
		{ ...student, orgSourcedId: 'washington', beginDate: '2025-10-01' },
		{ ...student, orgSourcedId: 'lincoln', userSourcedId: 'second' },
		{ ...student, orgSourcedId: 'washington', userSourcedId: 'second' }
	];
	const browse = (params: string) =>
		browseRoster(roster, new URLSearchParams('directory=students&' + params));
	expect(browse('asOf=2025-09-30&scope=lincoln').directory?.total).toBe(2);
	const after = browse('asOf=2025-10-01');
	expect(after.directory?.total).toBe(2);
	expect(after.directory?.rows.map((row) => row.id)).toEqual(
		expect.arrayContaining([user.sourcedId, 'second'])
	);
	expect(after.counts.find((item) => item.key === 'students')).toMatchObject({
		total: 2,
		schools: { lincoln: 1, washington: 2 }
	});
});

test('combines school and grade with identity search and opens the matching student', () => {
	const roster = rosterRows(requireResult(generateBaseline(sarah as DistrictConfig)).roster);
	const browse = (q: string) =>
		browseRoster(roster, new URLSearchParams('directory=students&school=lincoln&grade=03&' + q));
	const found = browse('q=EMMA');
	expect(found.directory?.rows.map((row) => row.id)).toEqual(['emma']);
	const email = roster.users.find((user) => user.sourcedId === 'emma')!.email!;
	expect(browse('q=' + encodeURIComponent(email)).directory?.total).toBe(1);
	expect(browse('q=ava').directory).toMatchObject({ total: 0, empty: false });
	expect(
		browseRoster(roster, new URLSearchParams('directory=students&grade=09')).directory?.total
	).toBe(0);
	expect(browse('record=emma').student?.user.sourcedId).toBe('emma');
	roster.roles = [];
	expect(browse('').directory?.empty).toBe(true);
});
