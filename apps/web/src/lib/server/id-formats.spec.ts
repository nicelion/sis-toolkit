import { rosterRows } from '#lib/roster.js';
import { expect, it } from 'vitest';
import { defaultCalendar } from '#lib/district-profile.js';
import { readDistrictProfileForm } from './district-profile-form';
import { generateDistrictBaseline } from './district-roster';

it('applies student ID settings saved through the district form', () => {
	const data = new FormData();
	const { terms, ...year } = defaultCalendar;
	for (const [key, value] of Object.entries(year)) data.set('calendar.' + key, value);
	for (const term of terms) {
		data.append('calendar.termTitle', term.title);
		data.append('calendar.termStartDate', term.startDate);
		data.append('calendar.termEndDate', term.endDate);
	}
	for (const [key, value] of Object.entries({
		name: 'Lake',
		seed: '42',
		school: '0',
		'school.0.name': 'South',
		'school.0.grade': '09',
		'school.0.studentsPerSchool': '1',
		'school.0.adminsPerSchool': '0',
		'school.0.teachersPerSchool': '0',
		'school.0.parentsPerStudent': '0',
		'email.student': '{sourcedId}@{domain}',
		'format.student': 'sequence',
		'padding.student': '4',
		'start.student': '7'
	}))
		data.set(key, value);
	const { profile, error } = readDistrictProfileForm(data);
	if (!profile) throw Error(error);
	expect(rosterRows(generateDistrictBaseline(profile).roster).users[0]).toMatchObject({
		sourcedId: '0007',
		email: '0007@example.edu'
	});
});
