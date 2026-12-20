import { generateBaseline, type DistrictConfig } from '@nicelion/oneroster-generator';
import { expect, test } from 'vitest';
import sarah from '../../../../../packages/oneroster-generator/examples/sarah.json';
import { requireResult } from './district-roster';
import { rosterRows } from '#lib/roster.js';
import { browseRoster } from './roster-browser';

function overlapping() {
	const roster = structuredClone(
		rosterRows(requireResult(generateBaseline(sarah as DistrictConfig)).roster)
	);
	const first = roster.classes.find((c) => c.schoolSourcedId === 'lincoln')!;
	first.periods = ['1', '2'];
	roster.classes.push({ ...first, sourcedId: 'extra', periods: ['2', '3'] });
	for (const person of ['emma', 'sarah']) {
		const row = roster.enrollments.find((e) => e.userSourcedId === person)!;
		roster.enrollments.push({
			...row,
			sourcedId: 'extra-' + person,
			classSourcedId: 'extra',
			beginDate: '2025-10-01',
			endDate: '2025-11-01'
		});
	}
	return roster;
}

test('overlapping periods flag each affected student and teacher once from start until exclusive end', () => {
	const roster = overlapping();
	const original = structuredClone(roster);
	const browse = (directory: string, condition: string, asOf: string, scope = '') =>
		browseRoster(
			roster,
			new URLSearchParams({ directory, condition, scope, asOf, ended: 'on', upcoming: 'on' })
		).directory?.rows.map((row) => row.id);
	const students = 'Potential student schedule conflicts';
	expect(browse('students', students, '2025-10-01')).toEqual(['emma']);
	expect(browse('staff', 'Potential teacher schedule conflicts', '2025-10-31', 'lincoln')).toEqual([
		'sarah'
	]);
	expect(browse('students', students, '2025-10-01', 'washington')).toEqual([]);
	expect(browse('students', students, '2025-09-30')).toEqual([]);
	expect(browse('students', students, '2025-11-01')).toEqual([]);
	expect(roster).toEqual(original);
});

test('only the two concurrent, comparable assignments are flagged on a teacher schedule', () => {
	const roster = overlapping();
	const extra = roster.classes.find((row) => row.sourcedId === 'extra')!;
	const teacher = roster.enrollments.find((row) => row.sourcedId === 'extra-sarah')!;
	const browse = () =>
		browseRoster(roster, new URLSearchParams('asOf=2025-10-01&directory=staff&record=sarah'));
	const flagged = () =>
		browse()
			.schedule?.current.filter((item) => item.conflict)
			.map((item) => item.period);
	roster.enrollments.push({ ...teacher, sourcedId: 'duplicate' });
	extra.periods = [' ', '4'];
	expect(flagged()).toEqual([]);
	extra.periods = [];
	expect(flagged()).toEqual([]);
	extra.periods = ['2'];
	extra.schoolSourcedId = 'washington';
	roster.enrollments = roster.enrollments.filter((row) => row.sourcedId !== 'duplicate');
	teacher.schoolSourcedId = 'washington';
	expect(flagged()).toEqual([]);
	extra.schoolSourcedId = teacher.schoolSourcedId = 'lincoln';
	expect(flagged()).toEqual(['1, 2', '2']);
	const term = roster.academicSessions.find((row) => row.sourcedId === extra.termSourcedIds[0])!;
	roster.academicSessions.push({ ...term, sourcedId: 'later', startDate: '2025-12-01' });
	extra.termSourcedIds = ['later'];
	expect(flagged()).toEqual([]);
});
