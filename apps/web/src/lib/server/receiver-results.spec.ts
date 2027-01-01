import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createOneRoster } from '@nicelion/oneroster';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { defaultCalendar } from '#lib/district-profile.js';
import { createDistrictProfile, listDistrictProfiles } from './district-profiles';
import { generateDistrictBaseline } from './district-roster';
import { readReceiverResults, saveReceiverObservation } from './receiver-results';
import { getExportZip, saveBaseline, saveBulkExport } from './roster-exports';

let databaseDirectory: string;

beforeEach(() => {
	databaseDirectory = mkdtempSync(join(tmpdir(), 'oneroster-receiver-test-'));
	vi.stubEnv('ONEROSTER_WEB_DB', join(databaseDirectory, 'districts.sqlite'));
});

afterEach(() => {
	vi.unstubAllEnvs();
	rmSync(databaseDirectory, { recursive: true, force: true });
});

function saveDistrict(name: string) {
	const counts = {
		studentsPerSchool: 1,
		teachersPerSchool: 1,
		adminsPerSchool: 1,
		parentsPerStudent: 1,
		coursesPerSchool: 1,
		classesPerSchool: 1
	};
	const profile = {
		name,
		seed: 11,
		sourcedId: 'district',
		schools: [
			{ name: 'East School', sourcedId: 'school-east', counts },
			{ name: 'West School', sourcedId: 'school-west', counts }
		],
		calendar: defaultCalendar,
		idPrefixes: {},
		emailTemplates: {}
	};
	createDistrictProfile(profile);
	const district = listDistrictProfiles().find((district) => district.name === name);
	if (!district) throw new Error('District profile was not saved.');
	saveBaseline(district.id, generateDistrictBaseline(profile));
	return district.id;
}

test('reopens independent delivery and receiver observations and records a replay of the saved ZIP', () => {
	const districtId = saveDistrict('Two-school district');
	const exportId = saveBulkExport(districtId, ['enrollments']);
	const initialZip = getExportZip(districtId, exportId)!;
	expect(createOneRoster({ version: '1.2' }).parse(Buffer.from(initialZip.zip)).valid).toBe(true);
	expect(readReceiverResults(districtId, exportId)).toMatchObject({
		archive: { filename: initialZip.filename, revision: 1 },
		observations: []
	});

	const expected = 'One user per sourcedId. Replays preserve existing class assignments.';
	const initial = {
		attempt: 'initial',
		deliveryStatus: 'delivered',
		importOutcome: 'unknown',
		expected,
		observed: '',
		duplicateUsers: 'unknown',
		duplicateAssignments: 'unknown'
	} as const;
	saveReceiverObservation(districtId, exportId, initial);

	const reopenedDistrict = listDistrictProfiles().find(
		(district) => district.name === 'Two-school district'
	)!;
	expect(readReceiverResults(reopenedDistrict.id, exportId)?.observations).toMatchObject([initial]);
	expect(getExportZip(reopenedDistrict.id, exportId)).toEqual(initialZip);

	const failed = { ...initial, attempt: 'replay', deliveryStatus: 'failed' } as const;
	saveReceiverObservation(reopenedDistrict.id, exportId, failed);
	expect(getExportZip(reopenedDistrict.id, exportId)?.zip).toEqual(initialZip.zip);
	const replay = {
		...initial,
		attempt: 'replay',
		importOutcome: 'unexpected',
		observed: 'One student record remained, but the receiver added a duplicate class enrollment.',
		duplicateUsers: 'no',
		duplicateAssignments: 'yes'
	} as const;
	saveReceiverObservation(reopenedDistrict.id, exportId, replay);

	expect(readReceiverResults(districtId, exportId)?.observations).toMatchObject([
		initial,
		failed,
		replay
	]);
	expect(getExportZip(districtId, exportId)).toEqual(initialZip);
});

test('links an observation to its saved comparison ZIP and rejects ZIPs from another district', () => {
	const districtId = saveDistrict('Two-school district');
	const otherDistrictId = saveDistrict('Other district');
	const baseline = saveBulkExport(districtId, ['enrollments']);
	const testedExport = saveBulkExport(districtId, ['enrollments']);
	const unrelated = saveBulkExport(otherDistrictId, ['enrollments']);
	const observation = {
		attempt: 'initial',
		deliveryStatus: 'delivered',
		importOutcome: 'as-expected',
		expected: 'Existing users remain linked to their classes after import.',
		observed: 'Both schools retained their roster.',
		duplicateUsers: 'no',
		duplicateAssignments: 'no'
	} as const;

	expect(() =>
		saveReceiverObservation(districtId, testedExport, {
			...observation,
			comparisonExportId: unrelated
		})
	).toThrow('Choose another saved ZIP from this district.');
	expect(readReceiverResults(districtId, testedExport)?.observations).toEqual([]);
	expect(saveReceiverObservation(otherDistrictId, testedExport, observation)).toBe(false);
	expect(readReceiverResults(otherDistrictId, testedExport)).toBeUndefined();

	saveReceiverObservation(districtId, testedExport, {
		...observation,
		comparisonExportId: baseline
	});
	expect(readReceiverResults(districtId, testedExport)?.observations).toMatchObject([
		{ ...observation, comparisonExportId: baseline }
	]);
	expect(readReceiverResults(districtId, baseline)?.observations).toEqual([]);
});
