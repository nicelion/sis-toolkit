import { rosterRows } from '#lib/roster.js';
import { readDistrictProfileForm } from './district-profile-form';
import { readFileSync } from 'node:fs';
import { generateFileSet, resolveConfig } from '@nicelion/oneroster-generator';
import { test, expect } from 'vitest';
import { binding, districtConfig, generateDistrictBaseline } from './district-roster';

test('publishes the two-school example with the same settings and parsed records as the API', () => {
	const example = JSON.parse(
		readFileSync('../../packages/oneroster-generator/examples/two-schools.json', 'utf8')
	);
	const counts = {
		studentsPerSchool: 1,
		teachersPerSchool: 1,
		adminsPerSchool: 0,
		parentsPerStudent: 0,
		coursesPerSchool: 1,
		classesPerSchool: 2
	};
	const profile = {
		seed: 401,
		name: 'Cedar Schools',
		sourcedId: '001',
		schools: [
			{ name: 'Cedar North', sourcedId: '002', counts },
			{ name: 'Cedar South', sourcedId: '003', counts: { ...counts, studentsPerSchool: 2 } }
		],
		calendar: {
			title: '2025-2026',
			startDate: '2025-08-01',
			endDate: '2026-06-30',
			terms: [{ title: 'Fall Term', startDate: '2025-08-01', endDate: '2025-12-20' }]
		},
		emailTemplates: { student: '{role}.{sourcedId}@{domain}' },
		idPrefixes: {}
	};
	const preview = resolveConfig(districtConfig(profile));
	if (!preview.valid) throw Error(JSON.stringify(preview.diagnostics));
	expect(preview.data.schools.map((school) => school.counts.students)).toEqual([1, 2]);
	const generated = generateFileSet(example);
	if (!generated.valid) throw Error(JSON.stringify(generated.diagnostics));
	const csv = binding.write(generated.data);
	const zip = binding.write(generateDistrictBaseline(profile).roster, 'zip');
	if (!csv.valid || !zip.valid) throw Error(JSON.stringify([csv.diagnostics, zip.diagnostics]));
	expect(binding.parse(zip.data)).toEqual(binding.parse(csv.data));
});

test('checks class term choices before saving a district and generates the chosen assignments', () => {
	const form = new FormData();
	for (const [key, value] of Object.entries({
		name: 'District',
		seed: '42',
		school: '0',
		'school.0.name': 'School',
		'school.0.grade': '09',
		'school.0.studentsPerSchool': '1',
		'school.0.teachersPerSchool': '1',
		'school.0.adminsPerSchool': '0',
		'school.0.parentsPerStudent': '0',
		'calendar.title': 'Year',
		'calendar.startDate': '2026-08-01',
		'calendar.endDate': '2027-07-01'
	}))
		form.set(key, value);
	for (const [title, start, end] of [
		['First', '2026-08-01', '2026-12-21'],
		['Last', '2027-01-09', '2027-06-20']
	]) {
		form.append('calendar.termTitle', title);
		form.append('calendar.termStartDate', start);
		form.append('calendar.termEndDate', end);
	}
	expect(readDistrictProfileForm(form).error).toContain('Select terms');
	form.set('classTerm', '1');
	const { profile } = readDistrictProfileForm(form);
	expect(profile).toBeDefined();
	const roster = rosterRows(generateDistrictBaseline(profile!).roster);
	const last = roster.academicSessions.find((row) => row.title === 'Last')!;
	expect(roster.classes[0].termSourcedIds).toEqual([last.sourcedId]);
	form.set('calendar.endDate', '2027-06-01');
	expect(readDistrictProfileForm(form).error).toContain('calendar.terms[1].endDate');
});
