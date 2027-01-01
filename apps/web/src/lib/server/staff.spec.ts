import { generateBaseline, type DistrictConfig } from '@nicelion/oneroster-generator';
import { expect, test } from 'vitest';
import sarah from '../../../../../packages/oneroster-generator/examples/sarah.json';
import { requireResult } from './district-roster';
import { rosterRows } from '#lib/roster.js';
import { browseRoster } from './roster-browser';

function sharedTeacher() {
	const roster = rosterRows(requireResult(generateBaseline(sarah as DistrictConfig)).roster);
	roster.enrollments = [];
	roster.roles = roster.roles.filter((role) => role.userSourcedId === 'sarah');
	const teacher = roster.roles.find((role) => role.role === 'teacher')!;
	roster.roles.push({
		...teacher,
		sourcedId: 'second-role',
		roleType: 'secondary',
		orgSourcedId: 'washington',
		beginDate: '2026-09-01',
		endDate: '2026-10-01'
	});
	return (params: string) => browseRoster(roster, new URLSearchParams('directory=staff&' + params));
}

test('counts a shared teacher once and excludes family-only schools after a teaching role ends', () => {
	const browse = sharedTeacher();
	const current = browse('asOf=2026-09-01&q=SLEE%40example.org');
	expect(current.counts.find((item) => item.key === 'staff')).toMatchObject({
		total: 1,
		schools: { lincoln: 1, washington: 1 }
	});
	expect(current.directory?.rows.map((row) => row.id)).toEqual(['sarah']);
	expect(browse('asOf=2026-10-01&scope=washington').directory?.total).toBe(0);
	expect(browse('asOf=2026-10-01&scope=lincoln').directory?.total).toBe(1);
});

test('shows ended and current assignments alongside family responsibilities across schools', () => {
	const profile = sharedTeacher()('asOf=2026-10-01&scope=lincoln&record=sarah').staff;
	expect(profile?.roles).toEqual(
		expect.arrayContaining([
			expect.objectContaining({
				role: 'teacher',
				organization: 'Lincoln',
				status: 'Current',
				roleType: 'primary'
			}),
			expect.objectContaining({
				role: 'teacher',
				organization: 'Washington',
				status: 'Ended',
				roleType: 'secondary',
				endDate: '2026-10-01'
			}),
			expect.objectContaining({ role: 'parent', organization: 'Washington', status: 'Current' })
		])
	);
});
