import { expect, type Page } from '@playwright/test';
import fixture from '../../../packages/oneroster-generator/examples/sarah.json' with { type: 'json' };
import { defaultCalendar } from '../src/lib/district-profile';

export async function saveLeeDistrict(
	page: Page,
	base: string,
	name: string,
	explicit = fixture.families.explicit
) {
	const fields = new URLSearchParams({
		name,
		seed: '58',
		familyMode: 'realistic',
		familyPreset: 'realistic',
		familyOverrides: JSON.stringify({ explicit })
	});
	const { terms, ...year } = defaultCalendar;
	for (const [key, value] of Object.entries(year)) fields.set('calendar.' + key, value);
	fields.set('calendar.termTitle', terms[0].title);
	fields.set('calendar.termStartDate', terms[0].startDate);
	fields.set('calendar.termEndDate', terms[0].endDate);
	for (const [index, school] of fixture.schools.entries()) {
		fields.append('school', String(index));
		const prefix = 'school.' + index + '.';
		fields.set(prefix + 'name', school.name);
		fields.set(prefix + 'grade', '03');
		fields.set(prefix + 'studentsPerSchool', String(school.counts.students));
		fields.set(prefix + 'teachersPerSchool', '1');
		fields.set(prefix + 'adminsPerSchool', '0');
		fields.set(prefix + 'parentsPerStudent', '2');
		if (school.overrides) fields.set(prefix + 'overrides', JSON.stringify(school.overrides));
	}
	const saved = await page.request.post(base + '/districts/new?/save', {
		headers: { origin: base, 'content-type': 'application/x-www-form-urlencoded' },
		data: fields.toString()
	});
	await expect(saved).toBeOK();
}
