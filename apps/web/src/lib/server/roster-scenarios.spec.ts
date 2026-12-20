import fixture from '../../../../../packages/oneroster-generator/examples/sarah.json';
import { readDistrictProfileForm } from './district-profile-form';
import { createOneRoster } from '@nicelion/oneroster';
import { exportSimulation } from './simulation';
import { applyScenario, generateBaseline, runSimulation } from '@nicelion/oneroster-generator';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseRoster } from '../../../tests/parse-roster';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { defaultCalendar, type DistrictProfile } from '#lib/district-profile.js';
import {
	createDistrictProfile,
	getDistrictProfile,
	listDistrictProfiles
} from './district-profiles';
import { generateDistrictBaseline, districtConfig } from './district-roster';
import {
	saveDeltaExport,
	listExports,
	getBulkOmissionUsers,
	getExportZip,
	readExportPreview,
	saveBaseline,
	saveBulkExport
} from './roster-exports';
import { previewRosterScenario, saveRosterScenario } from './roster-scenarios';
import { getRosterSnapshot, listRosterRevisions } from './roster-snapshots';

let directory: string;

beforeEach(() => {
	directory = mkdtempSync(join(tmpdir(), 'oneroster-scenarios-'));
	vi.stubEnv('ONEROSTER_WEB_DB', join(directory, 'districts.sqlite'));
});

afterEach(() => {
	vi.unstubAllEnvs();
	rmSync(directory, { recursive: true, force: true });
});

function createBaseline(familyMode?: DistrictProfile['familyMode']) {
	const counts = {
		studentsPerSchool: 2,
		teachersPerSchool: 1,
		adminsPerSchool: 0,
		parentsPerStudent: 0,
		coursesPerSchool: 1,
		classesPerSchool: 1
	};
	const profile: DistrictProfile = {
		name: 'Pine Valley Schools',
		familyMode,
		seed: 314,
		sourcedId: 'pine-valley',
		schools: [
			{ name: 'Pine Elementary', sourcedId: 'pine-elementary', counts },
			{ name: 'Pine Middle', sourcedId: 'pine-middle', counts }
		],
		calendar: defaultCalendar,
		idPrefixes: {},
		emailTemplates: {}
	};
	createDistrictProfile(profile);
	const [{ id }] = listDistrictProfiles();
	saveBaseline(id, generateDistrictBaseline(profile));
	const baseline = getRosterSnapshot(id)!;
	const teacher = baseline.dataset.users.find(
		(user) => user.sourcedId === 'teacher-2' && user.primaryOrgSourcedId === 'pine-middle'
	)!;
	return { id, profile, baseline, teacher };
}

function downloadRoster(id: string, exportId: string) {
	const zip = getExportZip(id, exportId)!.zip;
	const parsed = parseRoster(zip);
	return { zip, dataset: parsed };
}

test('previews, saves, reopens, and exports a dated access-only change for a teacher', () => {
	const { id, profile, baseline, teacher } = createBaseline();
	const baselineExport = saveBulkExport(id, undefined, 1);
	const before = downloadRoster(id, baselineExport).dataset;
	const operations = [{ kind: 'access', userId: teacher.sourcedId, enabledUser: 'false' }] as const;
	const effectiveDate = '2026-10-01';
	const modifiedAt = '2026-12-01T18:30:00.000Z';
	const preview = previewRosterScenario(id, { effectiveDate, operations }, modifiedAt);

	const generated = generateBaseline(districtConfig(profile));
	if (!generated.valid) throw Error('Expected a valid baseline');
	expect(baseline.snapshot).toEqual(generated.data);
	const transition = applyScenario(generated.data, { effectiveDate, modifiedAt, operations });
	if (!transition.valid) throw Error('Expected a valid proposal');
	expect(preview.snapshot).toEqual(transition.data.snapshot);
	expect(preview).toMatchObject({ sourceRevision: 1, effectiveDate, modifiedAt, operations });
	expect(preview.changes).toEqual([
		{
			file: 'users',
			sourcedId: teacher.sourcedId,
			before: teacher,
			after: { ...teacher, enabledUser: false }
		}
	]);
	expect(listRosterRevisions(id)).toEqual([{ revision: 1 }]);

	const revision = saveRosterScenario(id, preview.token);
	expect(revision).toBe(2);
	expect(getDistrictProfile(id)).toEqual(profile);
	const reopened = getRosterSnapshot(id)!;
	expect(reopened.snapshot).toEqual(transition.data.snapshot);
	expect(reopened.generatorScenario).toEqual(transition.data.scenario);
	expect(reopened.resolvedOperations).toEqual(operations);
	expect(reopened.historicalSettingsUnknown).toBe(false);
	expect(reopened).toMatchObject({
		revision: 2,
		scenario: { sourceRevision: 1, effectiveDate, modifiedAt, operations }
	});
	expect(reopened.dataset.users).toContainEqual({ ...teacher, enabledUser: false });
	expect(reopened.dataset.roles).toEqual(baseline.dataset.roles);
	expect(reopened.dataset.enrollments).toEqual(baseline.dataset.enrollments);
	expect(getRosterSnapshot(id, 1)).toEqual(baseline);

	const exportId = saveBulkExport(id, undefined, revision);
	expect(readExportPreview(id, exportId, 'users.csv', 1, teacher.sourcedId)?.archive.revision).toBe(
		2
	);
	const after = downloadRoster(id, exportId);
	expect(after.dataset).toEqual({
		...before,
		users: before.users.map((user) =>
			user.sourcedId === teacher.sourcedId ? { ...user, enabledUser: false } : user
		)
	});
	expect(getExportZip(id, exportId)?.zip).toEqual(after.zip);
});

test('requires a refreshed preview and re-enables the same teacher without rewriting history', () => {
	const { id, baseline, teacher } = createBaseline();
	const disabled = { kind: 'access', userId: teacher.sourcedId, enabledUser: 'false' } as const;
	const enabled = { ...disabled, enabledUser: 'true' } as const;
	const effectiveDate = '2026-10-02';
	const modifiedAt = '2026-12-02T12:00:00.000Z';

	const first = previewRosterScenario(id, { effectiveDate, operations: [disabled] }, modifiedAt);
	const stale = previewRosterScenario(
		id,
		{ effectiveDate: '2026-10-03', operations: [disabled] },
		modifiedAt
	);
	expect(saveRosterScenario(id, first.token)).toBe(2);
	expect(() => saveRosterScenario(id, stale.token)).toThrow('The roster revision changed.');
	expect(() =>
		previewRosterScenario(id, { effectiveDate: '2026-10-01', operations: [enabled] }, modifiedAt)
	).toThrow('Choose an Effective date on or after 2026-10-02.');

	expect(listRosterRevisions(id).map(({ revision }) => revision)).toEqual([2, 1]);
	const next = previewRosterScenario(id, { effectiveDate, operations: [enabled] }, modifiedAt);
	expect(next.changes).toEqual([
		{
			file: 'users',
			sourcedId: teacher.sourcedId,
			before: { ...teacher, enabledUser: false },
			after: teacher
		}
	]);
	expect(saveRosterScenario(id, next.token)).toBe(3);
	expect(getRosterSnapshot(id)?.dataset).toEqual(baseline.dataset);
	const historical = saveBulkExport(id, undefined, 2);
	expect(downloadRoster(id, historical).dataset.users).toContainEqual(
		expect.objectContaining({ sourcedId: teacher.sourcedId, enabledUser: false })
	);
});

test('retains both delta revisions and the exact ZIP after later changes', () => {
	const { id, baseline, teacher } = createBaseline();
	function setAccess(day: number, userId: string, enabledUser: 'true' | 'false') {
		const effectiveDate = '2026-10-0' + day;
		const preview = previewRosterScenario(
			id,
			{ effectiveDate, operations: [{ kind: 'access', userId, enabledUser }] },
			effectiveDate + 'T12:00:00.000Z'
		);
		saveRosterScenario(id, preview.token);
	}
	setAccess(1, teacher.sourcedId, 'false');
	setAccess(2, 'student-1', 'false');
	const exportId = saveDeltaExport(id, 1, 3);
	const zip = getExportZip(id, exportId)!.zip;
	const receiver = createOneRoster({ version: '1.2', receiverSnapshot: baseline.snapshot.roster });
	const parsed = receiver.parse(zip);
	if (!parsed.valid) throw Error(JSON.stringify(parsed.diagnostics));
	expect(parsed.data.files['users.csv']?.rows).toHaveLength(2);
	expect(getBulkOmissionUsers(id, 3)).toEqual([]);
	setAccess(3, teacher.sourcedId, 'true');
	expect(getExportZip(id, exportId)!.zip).toEqual(zip);
	expect(listExports(id)).toMatchObject([{ id: exportId, previousRevision: 1, revision: 3 }]);
	expect(readExportPreview(id, exportId, 'users.csv', 1, '')?.archive).toMatchObject({
		previousRevision: 1,
		revision: 3
	});
	expect(() => saveDeltaExport(id, 3, 2)).toThrow();
});

test('exports a transfer, arrival and group access change with the same saved records and selections', () => {
	const { id, baseline } = createBaseline();
	const schoolId = 'pine-middle';
	const classIds = baseline.dataset.classes
		.filter((row) => row.schoolSourcedId === schoolId)
		.map((row) => row.sourcedId);
	const effectiveDate = '2026-10-01';
	const preview = previewRosterScenario(
		id,
		{
			effectiveDate,
			operations: [
				{
					kind: 'school-transfer',
					userId: 'student-1',
					sourceSchoolId: 'pine-elementary',
					destinationSchoolId: schoolId,
					destinationClassIds: classIds
				},
				{
					kind: 'arrival',
					group: 'student',
					schoolId,
					grade: '09',
					count: 1,
					parentsPerStudent: 0,
					classIds
				}
			]
		},
		effectiveDate + 'T12:00:00.000Z'
	);
	saveRosterScenario(id, preview.token);
	const group = previewRosterScenario(
		id,
		{
			effectiveDate,
			operations: [
				{ kind: 'access', users: { ids: ['student-1', 'student-2'] }, enabledUser: 'false' }
			]
		},
		effectiveDate + 'T13:00:00.000Z'
	);
	saveRosterScenario(id, group.token);
	const simulation = exportSimulation(id, 3)!;
	expect(simulation.start).toEqual({ kind: 'snapshot', snapshot: baseline.snapshot });
	expect(simulation.steps[1].operations).toMatchObject([
		{ users: { resolvedIds: ['student-1', 'student-2'] } }
	]);
	const replay = runSimulation(JSON.parse(JSON.stringify(simulation)));
	if (!replay.valid) throw Error(JSON.stringify(replay.diagnostics));
	expect(replay.data.mismatches).toEqual([]);
	expect(replay.data.final).toEqual(getRosterSnapshot(id)!.snapshot);
	expect(replay.data.steps.map((step) => step.summary)).toEqual([preview.summary, group.summary]);
	expect(exportSimulation(id, 2)!.steps).toHaveLength(1);
});

test('preserves the generator snapshot and bulk manifest with generated organization IDs', () => {
	const { profile } = createBaseline();
	profile.name = 'Generated IDs';
	profile.sourcedId = '';
	for (const school of profile.schools) school.sourcedId = '';
	createDistrictProfile(profile);
	const { id } = listDistrictProfiles().find((row) => row.name === profile.name)!;
	saveBaseline(id, generateDistrictBaseline(profile));
	const generated = generateBaseline(districtConfig(profile));
	if (!generated.valid) throw Error('Expected a valid baseline');
	expect(getRosterSnapshot(id)!.snapshot).toEqual(generated.data);
	const zip = getExportZip(id, saveBulkExport(id))!.zip;
	const parsed = createOneRoster({ version: '1.2' }).parse(zip);
	if (!parsed.valid) throw Error('Expected a valid export');
	expect(parsed.data.manifest['source.systemCode']).toBeUndefined();
});

test('reopens shared families from SQLite and downloads their validated bulk ZIP', () => {
	const { id, baseline } = createBaseline('realistic');
	const reopened = getRosterSnapshot(id)!.snapshot;
	expect(reopened.families).toEqual(baseline.snapshot.families);
	const family = reopened.families!.find((family) => family.studentIds.length > 1)!;
	const { zip, dataset } = downloadRoster(id, saveBulkExport(id, undefined, 1));
	expect(createOneRoster({ version: '1.2' }).validate(zip).valid).toBe(true);
	expect(
		dataset.users.find((user) => user.sourcedId === family.adultIds[0])?.agentSourcedIds
	).toEqual(family.studentIds);
});

test('shows the generator population report for a reopened roster revision', async () => {
	const { familyReport } = await import('@nicelion/oneroster-generator');
	const { load } = await import('../../routes/districts/[id]/scenarios/+page.server.js');
	const { id, baseline } = createBaseline('realistic');
	const page = await load({
		params: { id },
		url: new URL('http://localhost/?revision=1')
	} as Parameters<typeof load>[0]);
	expect(page).toMatchObject({ familyReport: familyReport(baseline.snapshot) });
});

test('saves family overrides and staff reservations through the profile editor', () => {
	const form = new FormData();
	const { terms, ...year } = defaultCalendar;
	for (const [key, value] of Object.entries(year)) form.set('calendar.' + key, value);
	form.set('calendar.termTitle', terms[0].title);
	form.set('calendar.termStartDate', terms[0].startDate);
	form.set('calendar.termEndDate', terms[0].endDate);
	form.set('name', 'District');
	form.set('seed', '58');
	form.set('familyMode', 'realistic');
	form.set('familyPreset', 'minimal');
	form.set('family.staffParents', '0.4');
	form.set('family.ids', 'on');
	form.set('familyOverrides', JSON.stringify({ explicit: fixture.families.explicit }));
	for (const [index, school] of fixture.schools.entries()) {
		form.append('school', String(index));
		const prefix = 'school.' + index + '.';
		form.set(prefix + 'name', school.name);
		form.set(prefix + 'grade', '03');
		form.set(prefix + 'studentsPerSchool', String(school.counts.students));
		form.set(prefix + 'teachersPerSchool', '1');
		form.set(prefix + 'adminsPerSchool', '0');
		form.set(prefix + 'parentsPerStudent', '2');
		if (school.overrides) form.set(prefix + 'overrides', JSON.stringify(school.overrides));
	}
	const { profile, error } = readDistrictProfileForm(form);
	if (!profile) throw Error(error);
	const saved = getDistrictProfile(createDistrictProfile(profile))!;
	const baseline = generateDistrictBaseline(saved);
	expect(baseline.settings.families).toMatchObject({
		preset: 'minimal',
		staffParents: 0.4,
		metadata: { ids: true }
	});
	expect(baseline.families?.[0]).toMatchObject({ id: 'lee', adultIds: ['sarah'] });
	form.set('family.staffParents', '2');
	expect(readDistrictProfileForm(form).error).toContain('staffParents');
	form.set('familyOverrides', '{');
	expect(readDistrictProfileForm(form).error).toContain('JSON');
});
