import { generateBaseline, type DistrictConfig } from '@nicelion/oneroster-generator';
import { expect, test } from 'vitest';
import sarah from '../../../../../packages/oneroster-generator/examples/sarah.json';
import { requireResult } from './district-roster';
import { rosterRows } from '#lib/roster.js';
import { browseRoster } from './roster-browser';

test('a teacher profile includes assignments across schools ordered by period, with dated history', () => {
	const roster = structuredClone(
		rosterRows(requireResult(generateBaseline(sarah as DistrictConfig)).roster)
	);
	const teacher = roster.enrollments.find((r) => r.userSourcedId === 'sarah')!;
	const target = roster.classes.find((r) => r.schoolSourcedId === 'washington')!;
	roster.classes.find((r) => r.sourcedId === teacher.classSourcedId)!.periods = ['10'];
	target.periods = ['2'];
	roster.enrollments = [
		teacher,
		{
			...teacher,
			sourcedId: 'shared',
			schoolSourcedId: 'washington',
			classSourcedId: target.sourcedId
		},
		{ ...teacher, sourcedId: 'former', endDate: '2025-09-01' },
		{ ...teacher, sourcedId: 'next', beginDate: '2025-11-01' }
	];
	const result = browseRoster(
		roster,
		new URLSearchParams('scope=lincoln&directory=staff&record=sarah&asOf=2025-09-01')
	);
	expect(result.schedule?.current.map((item) => [item.period, item.school])).toEqual([
		['2', 'Washington'],
		['10', 'Lincoln']
	]);
	expect(result.schedule?.history.map((item) => [item.row.sourcedId, item.status])).toEqual([
		['former', 'Ended'],
		['next', 'Upcoming']
	]);
});
