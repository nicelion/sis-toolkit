import { generateBaseline, type DistrictConfig } from '@nicelion/oneroster-generator';
import { expect, test } from 'vitest';
import sarah from '../../../../../packages/oneroster-generator/examples/sarah.json';
import { requireResult } from './district-roster';
import { rosterRows } from '#lib/roster.js';
import { browseRoster } from './roster-browser';

test('counts a staff parent once per school regardless of number of dated contact roles', () => {
	const snapshot = requireResult(generateBaseline(sarah as DistrictConfig));
	const roster = rosterRows(snapshot.roster);
	roster.roles = roster.roles.map((role) =>
		role.orgSourcedId === 'washington' ? { ...role, beginDate: '2026-11-01' } : role
	);
	const browse = (date: string) =>
		browseRoster(
			roster,
			new URLSearchParams('directory=adults&scope=washington&q=slee%40example.org&asOf=' + date)
		);
	expect(browse('2026-10-31').directory?.total).toBe(0);
	const after = browse('2026-11-01');
	expect(after.directory?.rows.map((row) => row.id)).toEqual(['sarah']);
	expect(after.counts.find((c) => c.key === 'adults')).toMatchObject({
		total: 1,
		schools: { lincoln: 1, washington: 1 }
	});
});

test('orders local children first and keeps siblings within their primary family', () => {
	const config = structuredClone(sarah) as DistrictConfig;
	const lee = config.families!.explicit![0];
	config.families!.explicit!.push({
		id: 'other',
		composition: 'singleParent',
		students: lee.students.splice(3, 1),
		adults: [{ ref: 'sarah' }],
		relationships: lee.relationships.splice(3, 1)
	});
	const snapshot = requireResult(generateBaseline(config));
	const roster = rosterRows(snapshot.roster);
	const browse = (person: string) =>
		browseRoster(
			roster,
			new URLSearchParams('scope=washington&directory=' + person),
			undefined,
			snapshot
		).connections!;
	const adult = browse('adults&record=sarah');
	expect(adult.links.map((link) => link.id)).toEqual(['ava', 'emma', 'ethan', 'noah']);
	expect(adult.families).toEqual(['lee', 'other']);
	expect(browse('students&record=emma').siblings.map((s) => s.id)).toEqual([
		'ethan',
		'noah',
		'mia'
	]);
	expect(browse('students&record=mia').links).toEqual([]);
	expect(browse('students&record=noah').links[0]).toMatchObject({
		id: 'sarah',
		relationship: 'legalGuardian',
		guardian: true
	});
	expect(
		browseRoster(roster, new URLSearchParams('directory=students&record=noah')).connections
			?.links[0]
	).toMatchObject({ id: 'sarah', relationship: undefined, guardian: undefined });
});
