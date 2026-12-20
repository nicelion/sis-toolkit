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
