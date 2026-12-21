import { generateBaseline, type DistrictConfig } from '@nicelion/oneroster-generator';
import { expect, test } from 'vitest';
import sarah from '../../../../../packages/oneroster-generator/examples/sarah.json';
import { requireResult } from './district-roster';
import { rosterRows } from '#lib/roster.js';
import { browseRoster } from './roster-browser';

function fixture() {
	const roster = rosterRows(requireResult(generateBaseline(sarah as DistrictConfig)).roster);
	const browse = (query: string) => browseRoster(roster, new URLSearchParams(query));
	return { roster, browse };
}

test('shows the transfer destination on the effective date and keeps the ended assignment searchable', () => {
	const { roster, browse } = fixture();
	const old = roster.enrollments.find((r) => r.userSourcedId === 'emma')!;
	const target = roster.classes.find((r) => r.schoolSourcedId === 'washington')!;
	const date = '2025-11-01';
	roster.enrollments = [
		{ ...old, endDate: date },
		{
			...old,
			sourcedId: 'new',
			classSourcedId: target.sourcedId,
			schoolSourcedId: 'washington',
			beginDate: date
		}
	];
	const query = 'directory=enrollments&q=emma&asOf=' + date;
	expect(browse(query).directory?.rows.map((r) => r.id)).toEqual(['new']);
	expect(browse(query + '&scope=lincoln&ended=on').directory?.rows[0]).toMatchObject({
		id: old.sourcedId,
		values: { Status: 'Ended' }
	});
});

test('searching for a student retains both teachers and the whole section across term boundaries', () => {
	const { roster, browse } = fixture();
	const teacher = roster.enrollments.find((r) => r.userSourcedId === 'sarah')!;
	const other = roster.enrollments.find(
		(r) => r.role === 'teacher' && r.userSourcedId !== 'sarah'
	)!;
	roster.enrollments = roster.enrollments.filter((r) => r.schoolSourcedId === 'lincoln');
	roster.enrollments.push({
		...teacher,
		userSourcedId: other.userSourcedId,
		sourcedId: 'second',
		primary: false
	});
	const query = 'directory=sections&q=emma&record=' + teacher.classSourcedId;
	const current = browse(query + '&asOf=2025-08-01');
	expect(current.directory?.total).toBe(1);
	expect(current.directory?.rows[0].values.Occupancy).toBe('4');
	expect(current.section?.members).toHaveLength(6);
	expect(current.section?.members.filter((r) => r.match).map((r) => r.row.userSourcedId)).toEqual([
		'emma'
	]);
	expect(browse(query + '&asOf=2025-12-20').section?.members).toEqual([]);
	expect(browse(query + '&asOf=2025-07-31&upcoming=on').section?.members[0].status).toBe(
		'Upcoming'
	);
	expect(browse(query + '&asOf=2025-12-20&ended=on').section?.members[0].status).toBe('Ended');
	expect(
		browse('directory=sections&record=' + roster.classes[1].sourcedId).section?.members
	).toEqual([]);
});
