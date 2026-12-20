import { rosterRows } from '#lib/roster.js';
import type { Roster } from '#lib/roster.js';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseRoster } from '../../../tests/parse-roster';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { defaultCalendar, type DistrictProfile } from '#lib/district-profile.js';
import { createDistrictProfile, listDistrictProfiles } from './district-profiles';
import { generateDistrictBaseline, savedBaseline } from './district-roster';
import { getExportZip, saveBaseline, saveBulkExport } from './roster-exports';
import { previewRosterScenario, saveRosterScenario } from './roster-scenarios';
import { getRosterSnapshot, listRosterRevisions } from './roster-snapshots';

let directory: string;
const effectiveDate = '2026-10-15';
const modifiedAt = '2026-12-01T18:30:00.000Z';

beforeEach(() => {
	directory = mkdtempSync(join(tmpdir(), 'oneroster-departures-'));
	vi.stubEnv('ONEROSTER_WEB_DB', join(directory, 'districts.sqlite'));
});

afterEach(() => {
	vi.unstubAllEnvs();
	rmSync(directory, { recursive: true, force: true });
});

function createBaseline(configure?: (dataset: Roster) => void) {
	const counts = {
		studentsPerSchool: 9,
		teachersPerSchool: 3,
		adminsPerSchool: 1,
		parentsPerStudent: 0,
		coursesPerSchool: 1,
		classesPerSchool: 3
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
	const baseline = rosterRows(structuredClone(generateDistrictBaseline(profile).roster));
	configure?.(baseline);
	saveBaseline(id, savedBaseline(profile, baseline));
	return { id, baseline };
}

function downloadRoster(id: string, revision: number) {
	const exportId = saveBulkExport(id, undefined, revision);
	const { zip } = getExportZip(id, exportId)!;
	return parseRoster(zip);
}

test('previews and exports an exact count of district departures within one school and grade', () => {
	const { id, baseline } = createBaseline();
	const operations = [
		{ kind: 'departure', group: 'student', schoolId: 'pine-north', grade: '09', count: 2 }
	] as const;
	const input = { effectiveDate, operations };
	const preview = previewRosterScenario(id, input, modifiedAt);
	const selectedIds = ['student-1', 'student-5'];

	expect(
		preview.changes.filter(({ file }) => file === 'users').map(({ sourcedId }) => sourcedId)
	).toEqual(selectedIds);
	expect(previewRosterScenario(id, input, modifiedAt).changes).toEqual(preview.changes);
	expect(preview.changes.filter(({ file }) => file === 'roles')).toHaveLength(2);
	expect(preview.changes.filter(({ file }) => file === 'enrollments')).toHaveLength(2);
	expect(listRosterRevisions(id)).toEqual([{ revision: 1 }]);

	const revision = saveRosterScenario(id, preview.token);
	const after = downloadRoster(id, revision);
	expect(after.users).toEqual(
		baseline.users.map((user) =>
			selectedIds.includes(user.sourcedId) ? { ...user, enabledUser: false } : user
		)
	);
	expect(after.roles).toEqual(
		baseline.roles.map((role) =>
			selectedIds.includes(role.userSourcedId) ? { ...role, endDate: effectiveDate } : role
		)
	);
	expect(after.enrollments).toEqual(
		baseline.enrollments.map((enrollment) =>
			selectedIds.includes(enrollment.userSourcedId)
				? { ...enrollment, endDate: effectiveDate }
				: enrollment
		)
	);
	for (const { file, sourcedId, after: row } of preview.changes) {
		expect(after[file].find((candidate) => candidate.sourcedId === sourcedId)).toEqual(row);
	}
	expect(getRosterSnapshot(id, 1)?.dataset).toEqual(baseline);
	const selectedOperations = [{ ...operations[0], selectedUserIds: selectedIds }];
	expect(preview.operations).toEqual(selectedOperations);
	const users = {
		schoolId: 'pine-north',
		role: 'student',
		grade: '09',
		count: 2,
		order: 'sourcedId',
		resolvedIds: selectedIds
	};
	expect(getRosterSnapshot(id)?.generatorScenario?.operations).toEqual([
		{ kind: 'departure', users }
	]);
	expect(getRosterSnapshot(id)?.resolvedOperations).toEqual([{ kind: 'departure', users }]);
	expect(getRosterSnapshot(id)?.scenario).toMatchObject({
		operations: selectedOperations,
		effectiveDate
	});
});

test('preserves historical and future teaching assignments while departing the scoped staff', () => {
	const { id, baseline } = createBaseline((dataset) => {
		const currentTerm = dataset.academicSessions.find(({ type }) => type === 'term')!;
		const earlierTerm = {
			...currentTerm,
			sourcedId: 'earlier-term' as typeof currentTerm.sourcedId,
			startDate: '2026-08-01',
			endDate: effectiveDate
		};
		const futureTerm = {
			...currentTerm,
			sourcedId: 'future-term' as typeof currentTerm.sourcedId,
			startDate: '2026-12-22',
			endDate: '2027-06-01'
		};
		dataset.academicSessions.push(earlierTerm, futureTerm);
		const earlierClass = dataset.classes[4];
		const futureClass = dataset.classes[5];
		earlierClass.termSourcedIds = [earlierTerm.sourcedId];
		futureClass.termSourcedIds = [futureTerm.sourcedId];
		const teacher = dataset.users.find(({ sourcedId }) => sourcedId === 'teacher-4')!;
		teacher.enabledUser = false;
		dataset.roles.find(({ userSourcedId }) => userSourcedId === teacher.sourcedId)!.beginDate =
			'2026-10-14';
		for (const enrollment of dataset.enrollments) {
			if (enrollment.role !== 'teacher' || enrollment.schoolSourcedId !== 'pine-south') continue;
			enrollment.userSourcedId = teacher.sourcedId;
			if (enrollment.classSourcedId === dataset.classes[3].sourcedId) {
				enrollment.beginDate = '2026-10-14';
			}
		}
	});
	const operations = [
		{ kind: 'departure', group: 'staff', orgId: 'pine-south', role: 'teacher', count: 2 }
	] as const;
	const input = { effectiveDate, operations };
	const preview = previewRosterScenario(id, input, modifiedAt);
	expect(preview.operations).toEqual([
		{ ...operations[0], selectedUserIds: ['teacher-4', 'teacher-5'] }
	]);
	expect(
		preview.changes.filter(({ file }) => file === 'users').map(({ sourcedId }) => sourcedId)
	).toEqual(['teacher-5']);

	const before = downloadRoster(id, 1);
	const after = downloadRoster(id, saveRosterScenario(id, preview.token));
	expect(after.users).toEqual(
		before.users.map((user) =>
			user.sourcedId === 'teacher-5' ? { ...user, enabledUser: false } : user
		)
	);
	expect(after.roles).toEqual(
		before.roles.map((role) =>
			['teacher-4', 'teacher-5'].includes(role.userSourcedId)
				? { ...role, endDate: effectiveDate }
				: role
		)
	);
	const activeTeachingAssignment = baseline.enrollments.find(
		({ userSourcedId, beginDate }) => userSourcedId === 'teacher-4' && beginDate === '2026-10-14'
	)!;
	expect(after.enrollments).toEqual(
		before.enrollments.map((enrollment) =>
			enrollment.sourcedId === activeTeachingAssignment.sourcedId
				? { ...enrollment, endDate: effectiveDate }
				: enrollment
		)
	);
	for (const { file, sourcedId, after: row } of preview.changes) {
		expect(after[file].find((candidate) => candidate.sourcedId === sourcedId)).toEqual(row);
	}
	expect(getRosterSnapshot(id, 1)?.dataset).toEqual(baseline);
});

test('reports a departure shortfall without saving a new revision', () => {
	const { id } = createBaseline();
	const request = {
		kind: 'departure',
		group: 'student',
		schoolId: 'pine-north',
		grade: '09'
	} as const;
	const preview = previewRosterScenario(
		id,
		{ effectiveDate, operations: [{ ...request, count: 2 }] },
		modifiedAt
	);
	saveRosterScenario(id, preview.token);
	expect(() =>
		previewRosterScenario(id, { effectiveDate, operations: [{ ...request, count: 2 }] }, modifiedAt)
	).toThrow('Requested 2 departures. Eligible students in the selected group: 1.');
	expect(listRosterRevisions(id).map(({ revision }) => revision)).toEqual([2, 1]);
});

test.each([0, -1, 1.5])('requires a positive whole-person departure count (%s)', (count) => {
	const { id } = createBaseline();
	expect(() =>
		previewRosterScenario(
			id,
			{
				effectiveDate,
				operations: [
					{ kind: 'departure', group: 'staff', orgId: 'pine-south', role: 'teacher', count }
				]
			},
			modifiedAt
		)
	).toThrow('Enter a positive whole-person departure count.');
	expect(listRosterRevisions(id)).toEqual([{ revision: 1 }]);
});
