import { generateBaseline, type DistrictConfig } from '@nicelion/oneroster-generator';
import { expect, test } from 'vitest';
import sarah from '../../../../../packages/oneroster-generator/examples/sarah.json';
import { requireResult } from './district-roster';
import { rosterRows } from '#lib/roster.js';
import { browseRoster } from './roster-browser';

test('reads the selected identity and its roles from each revision even when names match', () => {
	const roster = rosterRows(requireResult(generateBaseline(sarah as DistrictConfig)).roster);
	const emma = roster.users.find((user) => user.sourcedId === 'emma')!;
	roster.users.unshift({ ...emma, sourcedId: 'another', email: 'another@example.org' });
	const query = new URLSearchParams('directory=students&record=emma');
	const later = structuredClone(roster);
	later.users.find((user) => user.sourcedId === 'emma')!.email = 'new@example.org';
	expect(browseRoster(later, query).raw?.[0]).toMatchObject({
		file: 'users.csv',
		row: { sourcedId: 'emma', email: 'new@example.org' }
	});
	expect(browseRoster(roster, query).raw).toEqual([
		{ file: 'users.csv', row: emma },
		...roster.roles
			.filter((role) => role.userSourcedId === 'emma')
			.map((row) => ({ file: 'roles.csv', row }))
	]);
});
test('shows saved records without calculated fields on non-person details', () => {
	const roster = rosterRows(requireResult(generateBaseline(sarah as DistrictConfig)).roster);
	for (const [directory, file, row] of [
		['', 'orgs.csv', roster.orgs.find((row) => row.type === 'school')!],
		['sections', 'classes.csv', roster.classes[0]],
		['courses', 'courses.csv', roster.courses[0]],
		['enrollments', 'enrollments.csv', roster.enrollments[0]]
	] as const) {
		const query = new URLSearchParams(
			directory ? { directory, record: row.sourcedId } : { scope: row.sourcedId }
		);
		expect(browseRoster(roster, query).raw).toEqual([{ file, row }]);
	}
});
