import { districtAccount, districtAccounts } from './district-accounts';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { exportFiles } from '#lib/export-selection.js';
import { bulkFiles, type Roster } from '#lib/roster.js';
import { createDistrictProfile, getDistrictProfile } from './district-profiles';
import { binding } from './district-roster';
import { getExportZip } from './roster-exports';
import { readReceiverResults } from './receiver-results';
import { previewRosterScenario, saveRosterScenario } from './roster-scenarios';
import { getRosterSnapshot, listRosterRevisions } from './roster-snapshots';

let directory: string;
let filename: string;
beforeEach(() => {
	directory = mkdtempSync(join(tmpdir(), 'oneroster-v2-'));
	filename = join(directory, 'districts.sqlite');
	vi.stubEnv('ONEROSTER_WEB_DB', filename);
});
afterEach(() => {
	vi.unstubAllEnvs();
	rmSync(directory, { recursive: true, force: true });
});

const effectiveDate = '2027-08-01';
const modifiedAt = '2027-08-01T12:00:00.000Z';
const year = { title: '2027–2028', startDate: effectiveDate, endDate: '2028-07-01' };
const term = { title: 'Autumn', startDate: effectiveDate, endDate: '2027-12-20' };
const baseline: Roster = {
	orgs: [
		{ sourcedId: '001', type: 'district', name: 'Old district' },
		{ sourcedId: '002', type: 'school', name: 'North', parentSourcedId: '001' }
	],
	users: [
		{
			sourcedId: '0007',
			enabledUser: true,
			givenName: 'Saved',
			familyName: 'Student',
			username: 'original',
			grades: ['09'],
			agentSourcedIds: [],
			primaryOrgSourcedId: '002'
		}
	],
	roles: [
		{
			sourcedId: 'role-7',
			orgSourcedId: '002',
			userSourcedId: '0007',
			role: 'student',
			roleType: 'primary'
		}
	],
	academicSessions: [
		{
			sourcedId: 'old',
			type: 'schoolYear',
			title: 'Year',
			schoolYear: '2027',
			startDate: '2026-08-01',
			endDate: '2027-07-01'
		},
		{
			sourcedId: 'fall',
			type: 'term',
			parentSourcedId: 'old',
			title: 'Fall',
			schoolYear: '2027',
			startDate: '2026-08-01',
			endDate: '2026-12-20'
		}
	],
	courses: [],
	classes: [],
	enrollments: []
};
const next = structuredClone(baseline);
next.academicSessions.push(
	{ ...year, sourcedId: 'y2', type: 'schoolYear', schoolYear: '2028' },
	{ ...term, sourcedId: 't2', type: 'term', parentSourcedId: 'y2', schoolYear: '2028' }
);

function legacyDatabase() {
	const db = new DatabaseSync(filename);
	db.exec(`
 PRAGMA user_version=2;
 CREATE TABLE district_profiles (id TEXT PRIMARY KEY,name TEXT,settings TEXT);
 CREATE TABLE roster_snapshots (district_id TEXT, revision INTEGER,dataset TEXT,file_counts TEXT,PRIMARY KEY(district_id,revision));
 CREATE TABLE roster_scenarios (district_id TEXT, revision INTEGER,source_revision INTEGER,effective_date TEXT,modified_at TEXT,operations TEXT,PRIMARY KEY(district_id,revision));
 CREATE TABLE roster_exports (id TEXT PRIMARY KEY,district_id TEXT,source_revision INTEGER,created_at TEXT,filename TEXT,zip BLOB);
 CREATE TABLE receiver_observations (id INTEGER PRIMARY KEY,export_id TEXT,comparison_export_id TEXT,recorded_at TEXT,attempt TEXT,delivery_status TEXT,import_outcome TEXT,expected TEXT,observed TEXT,duplicate_users TEXT,duplicate_assignments TEXT);
 INSERT INTO receiver_observations VALUES (1,'original',NULL,'2027-01-01','initial','delivered','as-expected','one student','found one','no','no');
 `);
	const counts = {
		studentsPerSchool: 99,
		teachersPerSchool: 0,
		adminsPerSchool: 0,
		parentsPerStudent: 0,
		coursesPerSchool: 0,
		classesPerSchool: 0
	};
	db.prepare("INSERT INTO district_profiles VALUES ('d','Old district',?)").run(
		JSON.stringify({
			seed: 17,
			sourcedId: '',
			idPrefixes: {},
			emailTemplates: {},
			schools: [{ id: 'internal', name: 'North', abbreviation: 'N', counts, sourcedId: '' }]
		})
	);
	for (const [index, roster] of [baseline, next].entries()) {
		db.prepare("INSERT INTO roster_snapshots VALUES ('d',?,?,?)").run(
			index + 1,
			JSON.stringify(roster),
			JSON.stringify(Object.fromEntries(exportFiles.map((file) => [file, roster[file].length])))
		);
	}
	db.prepare("INSERT INTO roster_scenarios VALUES ('d',2,1,?,?,?)").run(
		effectiveDate,
		modifiedAt,
		JSON.stringify([
			{
				kind: 'copy-class-schedule',
				sourceYearId: 'old',
				destination: {
					kind: 'created',
					termMappings: [{ sourceTermId: 'fall', destinationTerms: [0] }]
				}
			},
			{ kind: 'create-school-year', ...year, terms: [term] }
		])
	);
	const zip = binding.write(bulkFiles(baseline), 'zip');
	if (!zip.valid) throw new Error(JSON.stringify(zip.diagnostics));
	db.prepare(
		"INSERT INTO roster_exports VALUES ('original','d',1,'2027-01-01','original.zip',?)"
	).run(zip.data);
	db.close();
	return zip.data;
}

test('reopens saved rows, mappings, calendar dependencies and exact importer evidence across migration', () => {
	const bytes = legacyDatabase();
	const first = getRosterSnapshot('d', 1)!;
	expect(first.dataset).toEqual(baseline);
	expect(first.counts).toMatchObject({ orgs: 2, users: 1, roles: 1, academicSessions: 2 });
	expect(first.historicalSettingsUnknown).toBe(true);
	expect(getDistrictProfile('d')).toMatchObject({
		sourcedId: '001',
		schools: [{ id: 'internal', sourcedId: '002' }]
	});
	expect(first.snapshot.settings.schools).toMatchObject([{ sourcedId: '002', abbreviation: 'N' }]);
	const second = getRosterSnapshot('d')!;
	expect(second.dataset).toEqual(next);
	expect(second.snapshot.parentId).toBe(first.snapshot.revisionId);
	expect(second.snapshot.modifications?.['academicSessions.csv']?.t2).toBe(modifiedAt);
	expect(second.scenario?.operations.map((op) => op.kind)).toEqual([
		'create-school-year',
		'copy-class-schedule'
	]);
	expect(readReceiverResults('d', 'original')?.observations).toMatchObject([
		{ observed: 'found one' }
	]);
	expect(getExportZip('d', 'original')?.zip).toEqual(bytes);
	const review = previewRosterScenario(
		'd',
		{ effectiveDate, operations: [{ kind: 'access', userId: '0007', enabledUser: 'false' }] },
		modifiedAt
	);
	expect(saveRosterScenario('d', review.token)).toBe(3);
	expect(() => saveRosterScenario('d', review.token)).toThrow('revision changed');
	expect(getRosterSnapshot('d')?.snapshot.parentId).toBe(second.snapshot.revisionId);
	expect(listRosterRevisions('d')).toHaveLength(3);
	expect(getExportZip('d', 'original')?.zip).toEqual(bytes);
	expect(getRosterSnapshot('d', 1)).toEqual(first);
	expect(readdirSync(directory)).toContain('districts.sqlite.v2-backup');
});

test('rolls back a bad reference in a later revision, keeps a recoverable backup and retries safely', () => {
	const bytes = legacyDatabase();
	function replaceLast(roster: Roster) {
		const db = new DatabaseSync(filename);
		db.prepare('UPDATE roster_snapshots SET dataset=? WHERE revision=2').run(
			JSON.stringify(roster)
		);
		db.close();
	}
	const broken = structuredClone(next);
	broken.roles[0].userSourcedId = 'absent';
	replaceLast(broken);
	expect(() => getRosterSnapshot('d')).toThrow();
	replaceLast(next);
	expect(getRosterSnapshot('d', 1)?.dataset).toEqual(baseline);
	expect(getRosterSnapshot('d')?.dataset).toEqual(next);
	expect(getExportZip('d', 'original')?.zip).toEqual(bytes);
	// Recover the first backup to a new test path. A retry must never replace it.
	filename += '.v2-backup';
	vi.stubEnv('ONEROSTER_WEB_DB', filename);
	expect(() => getRosterSnapshot('d')).toThrow();
	replaceLast(next);
	expect(getRosterSnapshot('d', 1)?.dataset).toEqual(baseline);
	expect(getExportZip('d', 'original')?.zip).toEqual(bytes);
});

test('keeps previously issued IDs even if they disappear from a later saved roster', () => {
	legacyDatabase();
	const db = new DatabaseSync(filename);
	const earlier = structuredClone(baseline);
	earlier.users.push({ ...earlier.users[0], sourcedId: 'student-1', username: 'retired' });
	earlier.roles.push({
		...earlier.roles[0],
		sourcedId: 'retired-role',
		userSourcedId: 'student-1'
	});
	db.prepare(
		"UPDATE roster_snapshots SET dataset=?,file_counts=json_set(file_counts,'$.users',2,'$.roles',2) WHERE revision=1"
	).run(JSON.stringify(earlier));
	db.close();
	const current = getRosterSnapshot('d')!;
	expect(current.snapshot.reservations['users.csv']).toEqual(['0007', 'student-1']);
	expect(current.snapshot.reservations['roles.csv']).toContain('retired-role');
	expect(current.dataset).toEqual(next);
});

test('translates an archived access change without changing stored outcomes', () => {
	legacyDatabase();
	const db = new DatabaseSync(filename);
	const saved = structuredClone(next);
	saved.users[0].enabledUser = false;
	const operations = [{ kind: 'access', userId: '0007', enabledUser: 'false' }];
	db.prepare(
		'INSERT INTO roster_snapshots SELECT district_id,3,?,file_counts FROM roster_snapshots WHERE revision=2'
	).run(JSON.stringify(saved));
	db.prepare("INSERT INTO roster_scenarios VALUES ('d',3,2,?,?,?)").run(
		effectiveDate,
		modifiedAt,
		JSON.stringify(operations)
	);
	db.close();
	const latest = getRosterSnapshot('d')!;
	expect(latest.generatorScenario).toEqual({ effectiveDate, modifiedAt, operations });
	expect(latest.dataset).toEqual(saved);
});

test('legacy profiles without UUIDs remain readable alongside supported district SFTP accounts', () => {
	legacyDatabase();
	const legacy = getDistrictProfile('d')!;
	const id = createDistrictProfile({ ...legacy, name: 'New district' });
	expect(districtAccounts()).toEqual([
		{ id, name: 'New district', username: 'district-' + id, ready: false }
	]);
	expect(districtAccount('d')).toBeUndefined();
	expect(districtAccount(id)?.username).toBe('district-' + id);
	expect(getDistrictProfile('d')?.name).toBe('Old district');
});
