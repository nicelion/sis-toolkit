import {
	applyScenario,
	generateBaseline,
	type DistrictConfig
} from '@nicelion/oneroster-generator';
import { expect, test } from 'vitest';
import sarah from '../../../../../packages/oneroster-generator/examples/sarah.json';
import { requireResult } from './district-roster';
import { rosterRows } from '#lib/roster.js';
import { browseRoster } from './roster-browser';

test('only in-session sections can be empty or unstaffed even when ended assignments are shown', () => {
	const snapshot = requireResult(generateBaseline(sarah as DistrictConfig));
	const roster = rosterRows(snapshot.roster);
	roster.enrollments = roster.enrollments.map((row) =>
		(row.schoolSourcedId === 'lincoln' ? row.role === 'teacher' : row.role === 'student')
			? { ...row, endDate: '2025-11-01' }
			: row
	);
	const schools = (condition: string, asOf: string) =>
		browseRoster(
			roster,
			new URLSearchParams({ directory: 'sections', condition, asOf, ended: 'on' }),
			undefined,
			snapshot
		).directory?.rows.map((row) => row.values.School);
	expect(schools('No active teachers', '2025-11-01')).toEqual(['Lincoln']);
	expect(schools('No active students', '2025-11-01')).toEqual(['Washington']);
	for (const condition of ['No active teachers', 'No active students']) {
		expect(schools(condition, '2025-10-31')).toEqual([]);
		expect(schools(condition, '2025-12-20')).toEqual([]);
	}
});

test('compares distinct current students with the saved school maximum in each revision', () => {
	const baseline = requireResult(generateBaseline(sarah as DistrictConfig));
	const roster = rosterRows(baseline.roster);
	const emma = roster.enrollments.find((row) => row.userSourcedId === 'emma')!;
	roster.enrollments.push({ ...emma, sourcedId: 'duplicate' });
	const inspect = (maximum?: number) => {
		const snapshot =
			maximum === undefined
				? baseline
				: requireResult(
						applyScenario(baseline, {
							effectiveDate: '2025-11-01',
							modifiedAt: '2025-11-01T12:00:00.000Z',
							operations: [
								{
									kind: 'settings',
									settings: {
										schools: { lincoln: { maxClassSize: maximum, classSizePolicy: 'overfill' } }
									}
								}
							]
						})
					).snapshot;
		return browseRoster(
			roster,
			new URLSearchParams({ directory: 'sections', condition: 'Overcapacity', asOf: '2025-11-01' }),
			undefined,
			snapshot
		).directory;
	};
	expect(inspect(3)?.rows.map((row) => [row.values.School, row.values.Occupancy])).toEqual([
		['Lincoln', '4']
	]);
	expect(inspect(4)?.total).toBe(0);
	expect(inspect(5)?.total).toBe(0);
	expect(inspect()?.total).toBe(0);
});

test('counts an empty section in both findings only in the district and its own school', () => {
	const snapshot = requireResult(generateBaseline(sarah as DistrictConfig));
	const roster = rosterRows(snapshot.roster);
	roster.enrollments = roster.enrollments.filter((row) => row.schoolSourcedId !== 'lincoln');
	function totals(scope: string) {
		const overview = browseRoster(roster, new URLSearchParams({ scope }), undefined, snapshot);
		return Object.fromEntries(
			overview.indicators
				.filter((item) => item.directory === 'sections')
				.map((item) => [item.label, item.total])
		);
	}
	const findings = { 'No active students': 1, 'No active teachers': 1, Overcapacity: 0 };
	expect(totals('')).toMatchObject(findings);
	expect(totals('lincoln')).toMatchObject(findings);
	expect(totals('washington')).toMatchObject({ 'No active students': 0, 'No active teachers': 0 });
});
