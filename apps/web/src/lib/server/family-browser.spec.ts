import { generateBaseline, type DistrictConfig } from '@nicelion/oneroster-generator';
import { expect, test } from 'vitest';
import sarah from '../../../../../packages/oneroster-generator/examples/sarah.json';
import { requireResult } from './district-roster';
import { rosterRows } from '#lib/roster.js';
import { browseFamilies } from './family-browser';

test('finds the Lee family by contact and combined filters without linking Mia', () => {
	const snapshot = requireResult(generateBaseline(sarah as DistrictConfig));
	const result = browseFamilies(
		snapshot.families!,
		rosterRows(snapshot.roster),
		new URLSearchParams(
			'q=sarah+lee&blended=on&crossSchool=on&sharedGuardian=on&staffParent=on&family=lee&person=sarah'
		)
	);
	expect(result.matches.map((match) => match.id)).toEqual(['lee']);
	expect(result.selected?.students.map((student) => [student.id, student.contacts.length])).toEqual(
		[
			['emma', 1],
			['ethan', 1],
			['noah', 1],
			['ava', 1],
			['mia', 0]
		]
	);
	expect(
		result.selected?.person?.roles.map((role) => [role.school, role.role, role.roleType])
	).toEqual([
		['Lincoln', 'teacher', 'primary'],
		['Lincoln', 'parent', 'secondary'],
		['Lincoln', 'guardian', 'secondary'],
		['Washington', 'parent', 'primary']
	]);
});

test('follows Sarah across memberships while keeping siblings in their primary family', () => {
	const config = structuredClone(sarah) as DistrictConfig;
	const lee = config.families!.explicit![0];
	const ava = lee.students.splice(3, 1);
	config.families!.explicit!.push({
		id: 'other',
		composition: 'singleParent',
		students: ava,
		adults: [{ ref: 'sarah' }],
		relationships: lee.relationships.splice(3, 1)
	});
	const snapshot = requireResult(generateBaseline(config));
	const result = browseFamilies(
		snapshot.families!,
		rosterRows(snapshot.roster),
		new URLSearchParams('family=other&person=sarah&sharedGuardian=on')
	);
	expect(result.selected?.memberships).toEqual(['lee', 'other']);
	expect(result.selected?.students.map((s) => s.id)).toEqual(['ava']);
	expect(result.matches.map((match) => match.id)).toEqual(['lee', 'other']);
	for (const filter of ['blended', 'crossSchool'])
		expect(
			browseFamilies(
				snapshot.families!,
				rosterRows(snapshot.roster),
				new URLSearchParams(filter + '=on')
			).matches.map((match) => match.id)
		).toEqual(filter === 'blended' ? ['lee'] : []);
});

test('school and staff filters respect the dates of saved assignments', () => {
	const snapshot = requireResult(generateBaseline(sarah as DistrictConfig));
	const roster = rosterRows(snapshot.roster);
	roster.roles = roster.roles.map((r) =>
		r.userSourcedId === 'sarah' || r.userSourcedId === 'ava' ? { ...r, endDate: '2027-01-01' } : r
	);
	const params = new URLSearchParams('school=washington&staffParent=on');
	expect(browseFamilies(snapshot.families!, roster, params, '2026-11-01').total).toBe(1);
	expect(browseFamilies(snapshot.families!, roster, params, '2027-01-02').total).toBe(0);
});

test('keeps the explorer date when opening a family in a later revision', () => {
	const snapshot = requireResult(generateBaseline(sarah as DistrictConfig));
	const roster = rosterRows(snapshot.roster);
	roster.roles = roster.roles.map((role) =>
		role.orgSourcedId === 'washington' ? { ...role, beginDate: '2026-11-01' } : role
	);
	const family = browseFamilies(
		snapshot.families!,
		roster,
		new URLSearchParams('family=lee&person=sarah&asOf=2026-10-31'),
		'2026-11-01'
	);
	expect(family.selected?.person?.schools).toEqual([['lincoln', 'Lincoln']]);
});
