import { rosterRows } from '#lib/roster.js';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseRoster } from '../../../tests/parse-roster';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { defaultCalendar, type DistrictProfile } from '#lib/district-profile.js';
import { createDistrictProfile, listDistrictProfiles } from './district-profiles';
import { generateDistrictBaseline } from './district-roster';
import { getExportZip, saveBaseline, saveBulkExport } from './roster-exports';
import { previewRosterScenario, saveRosterScenario } from './roster-scenarios';
import { getRosterSnapshot } from './roster-snapshots';

let directory: string;
const effectiveDate = '2026-10-15';
const modifiedAt = '2026-12-01T18:30:00.000Z';

beforeEach(() => {
	directory = mkdtempSync(join(tmpdir(), 'oneroster-grade-progression-'));
	vi.stubEnv('ONEROSTER_WEB_DB', join(directory, 'districts.sqlite'));
});

afterEach(() => {
	vi.unstubAllEnvs();
	rmSync(directory, { recursive: true, force: true });
});

function createBaseline() {
	const counts = {
		studentsPerSchool: 4,
		teachersPerSchool: 1,
		adminsPerSchool: 0,
		parentsPerStudent: 0,
		coursesPerSchool: 1,
		classesPerSchool: 1
	};
	const profile: DistrictProfile = {
		name: 'Pine Valley Schools',
		seed: 314,
		sourcedId: 'pine-valley',
		schools: [
			{ name: 'Pine North', sourcedId: 'pine-north', counts },
			{ name: 'Pine South', sourcedId: 'pine-south', counts }
		],
		calendar: defaultCalendar,
		idPrefixes: {},
		emailTemplates: {}
	};
	createDistrictProfile(profile);
	const [{ id }] = listDistrictProfiles();
	const snapshot = generateDistrictBaseline(profile);
	saveBaseline(id, snapshot);
	const baseline = rosterRows(snapshot.roster);
	return { id, baseline };
}

function downloadRoster(id: string, revision: number) {
	const exportId = saveBulkExport(id, undefined, revision);
	const { zip } = getExportZip(id, exportId)!;
	return parseRoster(zip);
}

test('advances a selected student group while retaining their identities and class placement', () => {
	const { id, baseline } = createBaseline();
	const baselineExport = downloadRoster(id, 1);
	const operations = [{ kind: 'advance-grade', userIds: ['student-1', 'student-3'] }] as const;
	const preview = previewRosterScenario(id, { effectiveDate, operations }, modifiedAt);
	const expectedGrades = new Map([
		['student-1', ['10']],
		['student-3', ['12']]
	]);
	expect(preview.graduationCandidates).toEqual(['student-4', 'student-8']);
	expect(preview.changes).toMatchObject([
		{
			file: 'users',
			sourcedId: 'student-1',
			before: { grades: ['09'] },
			after: { grades: ['10'] }
		},
		{ file: 'users', sourcedId: 'student-3', before: { grades: ['11'] }, after: { grades: ['12'] } }
	]);

	const revision = saveRosterScenario(id, preview.token);
	const expected = {
		...baseline,
		users: baseline.users.map((user) => {
			const grades = expectedGrades.get(user.sourcedId);
			return grades ? { ...user, grades } : user;
		})
	};
	expect(getRosterSnapshot(id, revision)?.dataset).toEqual(expected);
	expect(downloadRoster(id, revision)).toEqual({ ...baselineExport, users: expected.users });
	expect(getRosterSnapshot(id, 1)?.dataset).toEqual(baseline);
});

test('previews terminal-grade candidates and exports a dated departure for the selected graduate', () => {
	const { id, baseline } = createBaseline();
	expect(downloadRoster(id, 1)).toEqual(baseline);
	const operations = [{ kind: 'graduation', userIds: ['student-4'] }] as const;
	const preview = previewRosterScenario(id, { effectiveDate, operations }, modifiedAt);
	expect(preview.graduationCandidates).toEqual(['student-4', 'student-8']);
	expect(preview.operations).toEqual(operations);
	expect(preview.changes).toMatchObject([
		{
			file: 'users',
			sourcedId: 'student-4',
			after: { enabledUser: false, grades: ['12'] }
		},
		{
			file: 'roles',
			after: { userSourcedId: 'student-4', endDate: effectiveDate }
		},
		{
			file: 'enrollments',
			after: { userSourcedId: 'student-4', endDate: effectiveDate }
		}
	]);

	const revision = saveRosterScenario(id, preview.token);
	const expected = {
		...baseline,
		users: baseline.users.map((user) =>
			user.sourcedId === 'student-4' ? { ...user, enabledUser: false } : user
		),
		roles: baseline.roles.map((role) =>
			role.userSourcedId === 'student-4' ? { ...role, endDate: effectiveDate } : role
		),
		enrollments: baseline.enrollments.map((enrollment) =>
			enrollment.userSourcedId === 'student-4'
				? { ...enrollment, endDate: effectiveDate }
				: enrollment
		)
	};
	expect(getRosterSnapshot(id, revision)?.dataset).toEqual(expected);
	expect(downloadRoster(id, revision)).toEqual(expected);
	expect(getRosterSnapshot(id, 1)?.dataset).toEqual(baseline);
	expect(() => previewRosterScenario(id, { effectiveDate, operations }, modifiedAt)).toThrow(
		'Choose students with an active student role'
	);
});

test('requires an explicit Graduation choice for terminal-grade students', () => {
	const { id } = createBaseline();
	expect(() =>
		previewRosterScenario(
			id,
			{ effectiveDate, operations: [{ kind: 'advance-grade', userIds: ['student-4'] }] },
			modifiedAt
		)
	).toThrow('Grade 12 requires an explicit Graduation choice for student-4.');
	expect(() =>
		previewRosterScenario(
			id,
			{ effectiveDate, operations: [{ kind: 'graduation', userIds: ['student-1'] }] },
			modifiedAt
		)
	).toThrow('Choose Grade 12 students for Graduation.');
	expect(getRosterSnapshot(id)?.revision).toBe(1);
});
