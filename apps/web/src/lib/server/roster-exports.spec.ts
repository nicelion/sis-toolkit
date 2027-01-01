import { rosterRows } from '#lib/roster.js';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createOneRoster } from '@nicelion/oneroster';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { defaultCalendar, type DistrictProfile } from '#lib/district-profile.js';
import { createDistrictProfile, listDistrictProfiles } from './district-profiles';
import { generateDistrictBaseline } from './district-roster';
import {
	getBulkOmissionUsers,
	getExportZip,
	listExports,
	previewBulkOmission,
	readExportPreview,
	saveBaseline,
	saveBulkExport,
	saveBulkOmission
} from './roster-exports';
import { previewRosterScenario, saveRosterScenario } from './roster-scenarios';

let directory: string;

beforeEach(() => {
	directory = mkdtempSync(join(tmpdir(), 'oneroster-bulk-'));
	vi.stubEnv('ONEROSTER_WEB_DB', join(directory, 'districts.sqlite'));
});

afterEach(() => {
	vi.unstubAllEnvs();
	rmSync(directory, { recursive: true, force: true });
});

function saveDistrict() {
	const schoolCounts = {
		studentsPerSchool: 1,
		teachersPerSchool: 1,
		adminsPerSchool: 0,
		parentsPerStudent: 1,
		coursesPerSchool: 1,
		classesPerSchool: 1
	};
	const profile: DistrictProfile = {
		name: 'Cedar Valley',
		sourcedId: '',
		seed: 11,
		schools: [
			{ name: 'Cedar North', sourcedId: '', counts: schoolCounts },
			{ name: 'Cedar South', sourcedId: '', counts: schoolCounts }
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

test('a complete Bulk export can use a specified saved Roster snapshot', () => {
	const { id, baseline } = saveDistrict();
	const exportId = saveBulkExport(id, undefined, 1);
	const archive = getExportZip(id, exportId)!;
	const parsed = createOneRoster({ version: '1.2' }).parse(archive.zip);

	expect(parsed.valid).toBe(true);
	if (!parsed.valid) return;
	expect(parsed.data.files['orgs.csv']?.rows).toEqual(baseline.orgs);
	expect(parsed.data.files['users.csv']?.rows).toEqual(baseline.users);
	const users = readExportPreview(id, exportId, 'users.csv', 1, '')!;
	expect(users.rows[0][users.headers.indexOf('enabledUser')]).toBe('true');
	expect(users.rows[0][users.headers.indexOf('primaryOrgSourcedId')]).toBe(
		baseline.users[0].primaryOrgSourcedId
	);
	expect(readExportPreview(id, exportId, 'manifest.csv', 1, '')!.rows).toContainEqual([
		'file.users',
		'bulk'
	]);
	expect(parsed.data.files['enrollments.csv']?.rows).toEqual(baseline.enrollments);
	expect(readExportPreview(id, exportId, null, 1, '')?.archive.revision).toBe(1);
	expect(() => saveBulkExport(id, undefined, 2)).toThrow('Roster revision 2 not found.');
});

test('a saved Bulk export must contain a user before they can be omitted', () => {
	const { id, baseline } = saveDistrict();
	const [user] = baseline.users;
	const orgExport = saveBulkExport(id, ['orgs'], 1);

	expect(getBulkOmissionUsers(id, 1)).toEqual([]);
	expect(() => previewBulkOmission(id, 1, user.sourcedId)).toThrow('saved Bulk export');
	expect(() => saveBulkOmission(id, 1, user.sourcedId)).toThrow('saved Bulk export');
	expect(listExports(id).map(({ id }) => id)).toEqual([orgExport]);
});

test('a Bulk omission test removes one published user and preserves the saved Roster snapshot', () => {
	const { id, baseline } = saveDistrict();
	const student = baseline.users.find(({ sourcedId }) => sourcedId === 'student-1')!;
	const agent = baseline.users.find(({ sourcedId }) => sourcedId === student.agentSourcedIds[0])!;
	const role = baseline.roles.find(({ userSourcedId }) => userSourcedId === student.sourcedId)!;
	const enrollment = baseline.enrollments.find(
		({ userSourcedId }) => userSourcedId === student.sourcedId
	)!;
	saveBulkExport(id, undefined, 1);
	const teacher = baseline.users.find(({ sourcedId }) => sourcedId === 'teacher-1')!;
	const accessChange = previewRosterScenario(
		id,
		{
			effectiveDate: '2026-10-01',
			operations: [{ kind: 'access', userId: teacher.sourcedId, enabledUser: 'false' }]
		},
		'2026-12-01T18:30:00.000Z'
	);
	const revision = saveRosterScenario(id, accessChange.token);
	expect(revision).toBe(2);

	expect(getBulkOmissionUsers(id, revision).map(({ sourcedId }) => sourcedId)).toContain(
		student.sourcedId
	);
	const preview = previewBulkOmission(id, revision, student.sourcedId);
	expect(preview).toMatchObject({
		user: { sourcedId: student.sourcedId },
		omitted: [
			{ file: 'users', sourcedId: student.sourcedId },
			{ file: 'roles', sourcedId: role.sourcedId },
			{ file: 'enrollments', sourcedId: enrollment.sourcedId }
		],
		agentReferences: [{ sourcedId: agent.sourcedId, before: [student.sourcedId], after: [] }]
	});
	const omissionId = saveBulkOmission(id, revision, student.sourcedId);
	const omissionZip = getExportZip(id, omissionId)!.zip;
	const parsed = createOneRoster({ version: '1.2' }).parse(omissionZip);
	expect(parsed.valid).toBe(true);
	if (!parsed.valid) return;
	expect(parsed.data.files['users.csv']!.rows).toHaveLength(5);
	expect(parsed.data.files['users.csv']!.rows).toContainEqual({ ...teacher, enabledUser: false });
	expect(
		parsed.data.files['users.csv']!.rows.some(({ sourcedId }) => sourcedId === student.sourcedId)
	).toBe(false);
	expect(
		parsed.data.files['roles.csv']!.rows.some(
			({ userSourcedId }) => userSourcedId === student.sourcedId
		)
	).toBe(false);
	expect(
		parsed.data.files['enrollments.csv']!.rows.some(
			({ userSourcedId }) => userSourcedId === student.sourcedId
		)
	).toBe(false);
	expect(
		parsed.data.files['users.csv']!.rows.find(({ sourcedId }) => sourcedId === agent.sourcedId)
	).toMatchObject({
		agentSourcedIds: []
	});
	const files = Object.entries(parsed.data.files);
	for (const [name, file] of files) {
		expect(file.mode).toBe('bulk');
		expect(file.rows.every((row) => !row.status && !row.dateLastModified)).toBe(true);
		expect(Object.entries(parsed.data.manifest)).toContainEqual([
			'file.' + name.slice(0, -4),
			'bulk'
		]);
	}

	const controlId = saveBulkExport(id, undefined, revision);
	const control = createOneRoster({ version: '1.2' }).parse(getExportZip(id, controlId)!.zip);
	expect(control.valid).toBe(true);
	if (!control.valid) return;
	expect(control.data.files['users.csv']!.rows).toContainEqual(student);
	expect(control.data.files['users.csv']!.rows).toContainEqual({ ...teacher, enabledUser: false });
	expect(control.data.files['users.csv']!.rows).toContainEqual(agent);
	expect(control.data.files['roles.csv']!.rows).toContainEqual(role);
	expect(control.data.files['enrollments.csv']!.rows).toContainEqual(enrollment);
	expect(readExportPreview(id, omissionId, null, 1, '')?.archive).toMatchObject({
		revision,
		omission: preview
	});
	expect(getExportZip(id, omissionId)?.zip).toEqual(omissionZip);
});

test('opening a legacy database requires a fresh path and leaves the original intact', () => {
	const filename = process.env.ONEROSTER_WEB_DB!;
	const legacy = new DatabaseSync(filename);
	legacy.exec(
		"CREATE TABLE district_profiles (name TEXT); INSERT INTO district_profiles VALUES ('Legacy')"
	);
	legacy.close();
	const original = readFileSync(filename);
	expect(() => listDistrictProfiles()).toThrow('ONEROSTER_WEB_DB');
	expect(readFileSync(filename)).toEqual(original);
});
