import { generateBaseline, type DistrictConfig } from '@nicelion/oneroster-generator';
import { expect, test } from 'vitest';
import sarah from '../../../../../packages/oneroster-generator/examples/sarah.json';
import { requireResult } from './district-roster';
import { rosterRows } from '#lib/roster.js';
import { browseRoster } from './roster-browser';
import { directoryCsv } from './directory';

test('downloads only visible columns of dated school matches as spreadsheet-safe text', () => {
	const roster = structuredClone(
		rosterRows(requireResult(generateBaseline(sarah as DistrictConfig)).roster)
	);
	const emma = roster.users.find((row) => row.sourcedId === 'emma')!;
	emma.givenName = ' =1+1';
	emma.familyName = 'North';
	emma.email = 'emma@example.org';
	const school = roster.orgs.find((row) => row.sourcedId === 'lincoln')!;
	school.name = 'First, "Lincoln"\nSchool';
	roster.roles.find((role) => role.userSourcedId === 'emma' && role.role === 'student')!.endDate =
		'2025-10-01';
	const csv = (date: string, scope: string) =>
		directoryCsv(
			browseRoster(
				roster,
				new URLSearchParams({ directory: 'students', scope, q: 'emma', asOf: date }),
				undefined,
				undefined,
				'all'
			).directory!
		);
	const header = '"Name","Grade","Schools","Email"\r\n';
	expect(csv('2025-09-30', 'lincoln')).toBe(
		header + '"\' =1+1 North","03","First, ""Lincoln""\nSchool","emma@example.org"\r\n'
	);
	expect(csv('2025-10-01', 'lincoln')).not.toContain('emma@example.org');
	expect(csv('2025-09-30', 'washington')).not.toContain('emma@example.org');
});
