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
import { getRosterSnapshot, listRosterRevisions } from './roster-snapshots';

let directory: string;
const schoolId = 'cedar-south';
const effectiveDate = '2026-10-01';
const modifiedAt = '2026-12-01T12:00:00.000Z';

beforeEach(() => {
	directory = mkdtempSync(join(tmpdir(), 'oneroster-arrivals-'));
	vi.stubEnv('ONEROSTER_WEB_DB', join(directory, 'districts.sqlite'));
});

afterEach(() => {
	vi.unstubAllEnvs();
	rmSync(directory, { recursive: true, force: true });
});

function createBaseline() {
	const counts = {
		studentsPerSchool: 1,
		teachersPerSchool: 1,
		adminsPerSchool: 0,
		parentsPerStudent: 0,
		coursesPerSchool: 1,
		classesPerSchool: 2
	};
	const profile: DistrictProfile = {
		name: 'Cedar Schools',
		sourcedId: 'cedar',
		seed: 401,
		schools: [
			{ name: 'Cedar North', sourcedId: 'cedar-north', counts },
			{ name: 'Cedar South', sourcedId: schoolId, counts }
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

function exportRevision(id: string, revision: number) {
	const exportId = saveBulkExport(id, undefined, revision);
	const zip = getExportZip(id, exportId)!.zip;
	return parseRoster(zip);
}

test('previews and exports exactly two new students with the chosen grade and class', () => {
	const { id, baseline } = createBaseline();
	const [section] = baseline.classes.filter(({ schoolSourcedId }) => schoolSourcedId === schoolId);
	const operation = {
		kind: 'arrival',
		group: 'student',
		count: 2,
		schoolId,
		grade: '10',
		classIds: [section.sourcedId]
	} as const;
	const input = { effectiveDate, operations: [operation] };
	const preview = previewRosterScenario(id, input, modifiedAt);

	const users = preview.changes.filter(({ file }) => file === 'users');
	const roles = preview.changes.filter(({ file }) => file === 'roles');
	const enrollments = preview.changes.filter(({ file }) => file === 'enrollments');
	expect(users).toHaveLength(2);
	expect(roles).toHaveLength(2);
	expect(enrollments).toHaveLength(2);
	expect(previewRosterScenario(id, input, modifiedAt).changes).toEqual(preview.changes);

	const revision = saveRosterScenario(id, preview.token);
	const saved = exportRevision(id, revision);
	expect(saved.users).toEqual([...baseline.users, ...users.map(({ after }) => after)]);
	expect(saved.roles).toEqual([...baseline.roles, ...roles.map(({ after }) => after)]);
	expect(saved.enrollments).toEqual([
		...baseline.enrollments,
		...enrollments.map(({ after }) => after)
	]);
	for (const { sourcedId, after } of users) {
		expect(after).toMatchObject({
			enabledUser: true,
			grades: ['10'],
			primaryOrgSourcedId: schoolId,
			agentSourcedIds: []
		});
		const exported = saved.users.find((user) => user.sourcedId === sourcedId);
		expect(exported?.givenName).toMatch(/\S/);
		expect(exported?.familyName).toMatch(/\S/);
		expect(saved.roles.filter(({ userSourcedId }) => userSourcedId === sourcedId)).toMatchObject([
			{
				role: 'student',
				roleType: 'primary',
				orgSourcedId: schoolId,
				beginDate: effectiveDate,
				endDate: undefined
			}
		]);
		expect(
			saved.enrollments.filter(({ userSourcedId }) => userSourcedId === sourcedId)
		).toMatchObject([
			{
				role: 'student',
				schoolSourcedId: schoolId,
				classSourcedId: section.sourcedId,
				beginDate: effectiveDate,
				endDate: '2026-12-21'
			}
		]);
	}
	expect(getRosterSnapshot(id, 1)?.dataset).toEqual(baseline);

	const secondPreview = previewRosterScenario(id, input, modifiedAt);
	const seen = new Set(
		[...baseline.users, ...baseline.roles, ...baseline.enrollments, ...preview.changes].map(
			({ sourcedId }) => sourcedId
		)
	);
	for (const { sourcedId } of secondPreview.changes) {
		expect(seen.has(sourcedId)).toBe(false);
		seen.add(sourcedId);
	}
	expect(listRosterRevisions(id).map(({ revision }) => revision)).toEqual([revision, 1]);
});

test('exports exact staff counts and only the selected staff class assignments', () => {
	const { id, baseline } = createBaseline();
	const sections = baseline.classes.filter(({ schoolSourcedId }) => schoolSourcedId === schoolId);
	const operations = [
		{
			kind: 'arrival',
			group: 'staff',
			count: 2,
			schoolId,
			role: 'teacher',
			classIds: sections.map(({ sourcedId }) => sourcedId)
		},
		{
			kind: 'arrival',
			group: 'staff',
			count: 1,
			schoolId: 'cedar-north',
			role: 'siteAdministrator',
			classIds: []
		}
	] as const;
	const preview = previewRosterScenario(id, { effectiveDate, operations }, modifiedAt);
	expect(preview.changes.filter(({ file }) => file === 'users')).toHaveLength(3);

	const revision = saveRosterScenario(id, preview.token);
	const saved = exportRevision(id, revision);
	const newRoles = saved.roles.slice(baseline.roles.length);
	expect(newRoles).toMatchObject([
		{ orgSourcedId: schoolId, role: 'teacher', beginDate: effectiveDate, endDate: undefined },
		{ orgSourcedId: schoolId, role: 'teacher', beginDate: effectiveDate, endDate: undefined },
		{
			orgSourcedId: 'cedar-north',
			role: 'siteAdministrator',
			beginDate: effectiveDate,
			endDate: undefined
		}
	]);

	const teacherIds = newRoles.slice(0, 2).map(({ userSourcedId }) => userSourcedId);
	const adminId = newRoles[2].userSourcedId;
	expect(saved.users.slice(baseline.users.length).map(({ sourcedId }) => sourcedId)).toEqual([
		...teacherIds,
		adminId
	]);
	const newEnrollments = saved.enrollments.slice(baseline.enrollments.length);
	expect(newEnrollments).toHaveLength(4);
	for (const userSourcedId of teacherIds) {
		expect(newEnrollments.filter((row) => row.userSourcedId === userSourcedId)).toMatchObject(
			sections.map(({ sourcedId }) => ({
				classSourcedId: sourcedId,
				schoolSourcedId: schoolId,
				role: 'teacher',
				primary: false,
				beginDate: effectiveDate,
				endDate: '2026-12-21'
			}))
		);
	}
	expect(newEnrollments.some(({ userSourcedId }) => userSourcedId === adminId)).toBe(false);
	expect(newEnrollments).toEqual(
		preview.changes.filter(({ file }) => file === 'enrollments').map(({ after }) => after)
	);
	expect(saved.enrollments.slice(0, baseline.enrollments.length)).toEqual(baseline.enrollments);
});

test('does not preview a fractional count, a class at another school, or a class at term end', () => {
	const { id, baseline } = createBaseline();
	const localClass = baseline.classes.find(({ schoolSourcedId }) => schoolSourcedId === schoolId)!;
	const otherClass = baseline.classes.find(({ schoolSourcedId }) => schoolSourcedId !== schoolId)!;
	const operation = {
		kind: 'arrival',
		group: 'student',
		schoolId,
		count: 1,
		grade: '10',
		classIds: [localClass.sourcedId]
	} as const;
	expect(() =>
		previewRosterScenario(
			id,
			{ effectiveDate, operations: [{ ...operation, count: 1.5 }] },
			modifiedAt
		)
	).toThrow('Enter a positive whole-person arrival count.');
	expect(() =>
		previewRosterScenario(
			id,
			{ effectiveDate, operations: [{ ...operation, classIds: [otherClass.sourcedId] }] },
			modifiedAt
		)
	).toThrow('Choose initial classes at the selected school.');
	expect(() =>
		previewRosterScenario(id, { effectiveDate: '2026-12-21', operations: [operation] }, modifiedAt)
	).toThrow('has no term on the Effective date.');
	expect(listRosterRevisions(id).map(({ revision }) => revision)).toEqual([1]);
});

test('an arriving aide keeps the staff role and uses an extended class enrollment role', () => {
	const { id, baseline } = createBaseline();
	const section = baseline.classes.find((row) => row.schoolSourcedId === schoolId)!;
	const operations = [
		{
			kind: 'arrival',
			group: 'staff',
			count: 1,
			schoolId,
			role: 'aide',
			classIds: [section.sourcedId]
		}
	] as const;
	const preview = previewRosterScenario(id, { effectiveDate, operations }, modifiedAt);
	const saved = exportRevision(id, saveRosterScenario(id, preview.token));
	const userSourcedId = saved.users.at(-1)!.sourcedId;
	expect(saved.roles.at(-1)).toMatchObject({ userSourcedId, role: 'aide' });
	expect(saved.enrollments.at(-1)).toMatchObject({ userSourcedId, role: 'ext:aide' });
});

test('a settings revision governs linked arrivals without changing earlier records', () => {
	const { id, baseline } = createBaseline();
	const edit = previewRosterScenario(
		id,
		{
			effectiveDate,
			operations: [
				{
					kind: 'settings',
					settings: {
						schools: {
							[schoolId]: {
								counts: { parentsPerStudent: 1 },
								emails: { student: '{sourcedId}@new.test' },
								idFormats: { student: { kind: 'sequence', prefix: 'learner-', padding: 3 } }
							}
						}
					}
				}
			]
		},
		modifiedAt
	);
	expect(edit.changes).toEqual([]);
	saveRosterScenario(id, edit.token);
	const preview = previewRosterScenario(
		id,
		{
			effectiveDate: '2026-10-02',
			operations: [
				{
					kind: 'arrival',
					group: 'student',
					grade: '10',
					schoolId,
					count: 1,
					classIds: []
				}
			]
		},
		modifiedAt
	);
	const revision = saveRosterScenario(id, preview.token);
	const saved = exportRevision(id, revision);
	expect(saved.users).toEqual([
		...baseline.users,
		...preview.changes.filter((c) => c.file === 'users').map((c) => c.after)
	]);
	expect(saved.users.slice(baseline.users.length)).toMatchObject([
		{ sourcedId: 'parent-1', agentSourcedIds: ['learner-001'] },
		{ sourcedId: 'learner-001', email: 'learner-001@new.test', agentSourcedIds: ['parent-1'] }
	]);
	expect(saved.roles.slice(baseline.roles.length)).toMatchObject([
		{ role: 'parent', beginDate: '2026-10-02' },
		{ role: 'student', beginDate: '2026-10-02' }
	]);
	expect(saved.enrollments).toEqual(baseline.enrollments);
	expect(getRosterSnapshot(id, revision)?.generatorScenario).toEqual(preview.generatorScenario);
});
