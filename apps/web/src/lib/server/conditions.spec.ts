import { generateBaseline, type DistrictConfig } from '@nicelion/oneroster-generator';
import { expect, test } from 'vitest';
import sarah from '../../../../../packages/oneroster-generator/examples/sarah.json';
import { requireResult } from './district-roster';
import { rosterRows } from '#lib/roster.js';
import { browseRoster } from './roster-browser';

test('a student is unassigned from the exclusive end date even when ended assignments are visible', () => {
	const snapshot = requireResult(generateBaseline(sarah as DistrictConfig));
	const roster = rosterRows(snapshot.roster);
	roster.enrollments = roster.enrollments.map((row) =>
		row.userSourcedId === 'emma' ? { ...row, endDate: '2025-11-01' } : row
	);
	const browse = (asOf: string) =>
		browseRoster(
			roster,
			new URLSearchParams({
				asOf,
				directory: 'students',
				condition: 'unassigned-students',
				ended: 'on'
			}),
			undefined,
			snapshot
		);
	expect(browse('2025-10-31').directory?.total).toBe(0);
	expect(browse('2025-11-01').directory?.rows.map((row) => row.id)).toEqual(['emma']);
});
test('a shared teacher assigned at Lincoln needs a section only at Washington', () => {
	const snapshot = requireResult(generateBaseline(sarah as DistrictConfig));
	const roster = rosterRows(snapshot.roster);
	const teaching = roster.roles.find(
		(row) => row.userSourcedId === 'sarah' && row.role === 'teacher'
	)!;
	roster.roles.push({ ...teaching, orgSourcedId: 'washington' });
	const browse = (scope: string) =>
		browseRoster(
			roster,
			new URLSearchParams({
				scope,
				directory: 'staff',
				condition: 'unassigned-teachers'
			}),
			undefined,
			snapshot
		);
	expect(browse('').directory?.total).toBe(0);
	expect(browse('lincoln').directory?.total).toBe(0);
	expect(browse('washington').directory?.rows.map((row) => row.id)).toEqual(['sarah']);
});
test('missing contact metadata stays informational even with shared family membership and agent links', () => {
	const snapshot = structuredClone(requireResult(generateBaseline(sarah as DistrictConfig)));
	const roster = rosterRows(snapshot.roster);
	snapshot.families![0].relationships = snapshot.families![0].relationships.filter(
		(link) => link.studentId !== 'emma'
	);
	const condition = 'missing-contacts';
	const result = browseRoster(
		roster,
		new URLSearchParams({ directory: 'students', condition }),
		undefined,
		snapshot
	);
	expect(result.indicators).toContainEqual({
		directory: 'students',
		key: condition,
		label: 'Students without known parents or guardians',
		total: 2,
		informational: true
	});
	expect(result.directory?.rows.map((row) => row.id)).toEqual(['emma', 'mia']);
});

test('unknown condition never returns unfiltered download rows', () => {
	const snapshot = requireResult(generateBaseline(sarah as DistrictConfig));
	const directory = browseRoster(
		rosterRows(snapshot.roster),
		new URLSearchParams('directory=students&condition=unknown'),
		undefined,
		snapshot,
		'all'
	).directory!;
	expect(directory.rows).toEqual([]);
	expect(directory.filters.find((filter) => filter.key === 'condition')?.options).toContainEqual({
		value: 'unknown',
		label: 'unknown (unavailable)'
	});
});
