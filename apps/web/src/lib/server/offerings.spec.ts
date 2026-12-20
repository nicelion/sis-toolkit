import { generateBaseline, type DistrictConfig } from '@nicelion/oneroster-generator';
import { expect, test } from 'vitest';
import sarah from '../../../../../packages/oneroster-generator/examples/sarah.json';
import { requireResult } from './district-roster';
import { rosterRows } from '#lib/roster.js';
import { browseRoster } from './roster-browser';

test('keeps empty courses and out-of-session sections distinct across schools with identical titles', () => {
	const roster = rosterRows(requireResult(generateBaseline(sarah as DistrictConfig)).roster);
	roster.enrollments = [];
	roster.courses = roster.courses.map((row) => ({ ...row, title: 'Algebra' }));
	roster.classes = roster.classes.map((row) => ({ ...row, title: 'Morning', grades: ['03'] }));
	roster.courses.push({ ...roster.courses[0], sourcedId: 'unused' });
	const browse = (params: string) =>
		browseRoster(roster, new URLSearchParams('asOf=2001-01-01&' + params));
	expect(browse('directory=courses').directory?.total).toBe(3);
	expect(browse('directory=courses&record=unused').course?.sections).toEqual([]);
	expect(
		browse('directory=courses&record=' + roster.courses[0].sourcedId).course?.sections.map(
			(row) => row.sourcedId
		)
	).toEqual([roster.classes[0].sourcedId]);
	const term = roster.academicSessions.find(
		(row) => row.sourcedId === roster.classes[0].termSourcedIds[0]
	)!;
	const found = browse(
		'directory=sections&school=lincoln&grade=03&q=algebra&term=' + encodeURIComponent(term.title)
	);
	expect(found.directory?.rows.map((row) => row.id)).toEqual([roster.classes[0].sourcedId]);
	expect(browse('directory=sections&term=missing').directory?.total).toBe(0);
});

test('looks up section capacity by school in the inspected revision', () => {
	const config = structuredClone(sarah) as DistrictConfig;
	const baseline = requireResult(generateBaseline(config));
	const roster = rosterRows(baseline.roster);
	const row = roster.classes[0];
	const inspect = (snapshot: typeof baseline) =>
		browseRoster(
			roster,
			new URLSearchParams({ directory: 'sections', record: row.sourcedId }),
			undefined,
			snapshot
		).section;
	expect(inspect(baseline)).toMatchObject({
		row: { sourcedId: row.sourcedId },
		school: 'Lincoln',
		capacity: undefined
	});
	config.schools![0].maxClassSize = 20;
	config.schools![1].maxClassSize = 15;
	expect(inspect(requireResult(generateBaseline(config)))?.capacity).toBe(20);
});
