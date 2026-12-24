import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { migrateDistricts } from './migrate-districts';
import { DatabaseSync } from 'node:sqlite';
import {
	defaultCalendar,
	type DistrictProfile,
	type AcademicCalendar,
	type SessionDates,
	type SchoolProfile
} from '#lib/district-profile.js';

type StoredDistrictSettings = Omit<DistrictProfile, 'name' | 'schools' | 'calendar'> & {
	calendar?:
		| AcademicCalendar
		| (SessionDates & { termTitle: string; termStartDate: string; termEndDate: string });
	schools: (SchoolProfile & { courseTitles?: string[]; courses?: { title: string }[] })[];
};

export function withDatabase<Result>(operation: (database: DatabaseSync) => Result): Result {
	const filename = resolve(process.env.ONEROSTER_WEB_DB || '.data/districts-v2.sqlite');
	mkdirSync(dirname(filename), { recursive: true });
	const database = new DatabaseSync(filename);
	try {
		database.exec('PRAGMA busy_timeout = 5000');
		if (database.prepare('PRAGMA user_version').get()?.user_version !== 10) {
			database.exec('BEGIN IMMEDIATE');
			try {
				const version = database.prepare('PRAGMA user_version').get()?.user_version;

				// Another process may have completed the migration while we waited for the lock.
				if (version === 10) {
					database.exec('COMMIT');
				} else {
					if (version === 2) migrateDistricts(database, filename, readDistrictProfile);
					else if (
						version !== 3 &&
						version !== 4 &&
						version !== 5 &&
						version !== 6 &&
						version !== 7 &&
						version !== 8 &&
						version !== 9 &&
						(version !== 0 || database.prepare('SELECT 1 FROM sqlite_schema LIMIT 1').get())
					) {
						throw new Error(
							'Incompatible district database. Set ONEROSTER_WEB_DB to a fresh path.'
						);
					}
					database.exec(`
			CREATE TABLE IF NOT EXISTS district_profiles (
				id TEXT PRIMARY KEY NOT NULL,
				name TEXT NOT NULL,
				settings TEXT NOT NULL CHECK (json_valid(settings))
			) STRICT;
			CREATE TABLE IF NOT EXISTS course_catalog (
				id TEXT PRIMARY KEY NOT NULL,
				title TEXT NOT NULL,
				subjects TEXT NOT NULL CHECK (json_valid(subjects))
			) STRICT;
			CREATE TABLE IF NOT EXISTS roster_snapshots (
				district_id TEXT NOT NULL REFERENCES district_profiles(id),
				revision INTEGER NOT NULL,
				dataset TEXT NOT NULL CHECK (json_valid(dataset)),
				historical_settings_unknown INTEGER NOT NULL DEFAULT 0,
				file_counts TEXT NOT NULL CHECK (json_valid(file_counts)),
				PRIMARY KEY (district_id, revision)
			) STRICT;
			CREATE TABLE IF NOT EXISTS roster_scenarios (
				district_id TEXT NOT NULL,
				revision INTEGER NOT NULL,
				source_revision INTEGER NOT NULL CHECK (revision = source_revision + 1),
				effective_date TEXT NOT NULL,
				modified_at TEXT NOT NULL,
				generator_scenario TEXT, resolved_operations TEXT,
				operations TEXT NOT NULL CHECK (json_valid(operations)),
				PRIMARY KEY (district_id, revision),
				FOREIGN KEY (district_id, source_revision) REFERENCES roster_snapshots(district_id, revision),
				FOREIGN KEY (district_id, revision) REFERENCES roster_snapshots(district_id, revision)
			) STRICT;
			CREATE TABLE IF NOT EXISTS roster_exports (
				id TEXT PRIMARY KEY NOT NULL,
				district_id TEXT NOT NULL,
				source_revision INTEGER NOT NULL,
				created_at TEXT NOT NULL,
				filename TEXT NOT NULL,
				zip BLOB NOT NULL,
				FOREIGN KEY (district_id, source_revision) REFERENCES roster_snapshots(district_id, revision)
			) STRICT;
			CREATE INDEX IF NOT EXISTS roster_exports_by_district ON roster_exports(district_id, created_at);
			CREATE TABLE IF NOT EXISTS delta_exports (
				export_id TEXT PRIMARY KEY NOT NULL REFERENCES roster_exports(id),
				district_id TEXT NOT NULL,
				previous_revision INTEGER NOT NULL,
				FOREIGN KEY (district_id, previous_revision) REFERENCES roster_snapshots(district_id, revision)
			) STRICT;
			CREATE TABLE IF NOT EXISTS bulk_omission_tests (
				export_id TEXT PRIMARY KEY NOT NULL REFERENCES roster_exports(id),
				details TEXT NOT NULL CHECK (json_valid(details))
			) STRICT;
			CREATE TABLE IF NOT EXISTS export_files (
				export_id TEXT NOT NULL REFERENCES roster_exports(id),
				position INTEGER NOT NULL,
				name TEXT NOT NULL,
				headers TEXT NOT NULL CHECK (json_valid(headers)),
				row_count INTEGER NOT NULL,
				PRIMARY KEY (export_id, name)
			) STRICT;
			CREATE TABLE IF NOT EXISTS export_rows (
				export_id TEXT NOT NULL,
				file TEXT NOT NULL,
				row_number INTEGER NOT NULL,
				cells TEXT NOT NULL CHECK (json_valid(cells)),
				PRIMARY KEY (export_id, file, row_number),
				FOREIGN KEY (export_id, file) REFERENCES export_files(export_id, name)
			) STRICT, WITHOUT ROWID;
			CREATE TABLE IF NOT EXISTS receiver_observations (
				id INTEGER PRIMARY KEY,
				export_id TEXT NOT NULL REFERENCES roster_exports(id),
				comparison_export_id TEXT REFERENCES roster_exports(id),
				recorded_at TEXT NOT NULL,
				attempt TEXT NOT NULL,
				delivery_status TEXT NOT NULL,
				import_outcome TEXT NOT NULL,
				expected TEXT NOT NULL,
				observed TEXT NOT NULL,
				duplicate_users TEXT NOT NULL,
				duplicate_assignments TEXT NOT NULL
			) STRICT;
			CREATE INDEX IF NOT EXISTS receiver_observations_by_export ON receiver_observations(export_id);
			CREATE TABLE IF NOT EXISTS generation_runs (
				district_id TEXT PRIMARY KEY NOT NULL,
				revision INTEGER NOT NULL CHECK(revision=1),
				recipe TEXT NOT NULL CHECK(json_valid(recipe)),
				generation_ms REAL NOT NULL,
				persistence_ms REAL NOT NULL,
				FOREIGN KEY(district_id,revision) REFERENCES roster_snapshots(district_id,revision)
			) STRICT;
			CREATE TABLE IF NOT EXISTS exchange_exports (
				export_id TEXT PRIMARY KEY NOT NULL REFERENCES roster_exports(id),
				name TEXT NOT NULL,
				profile TEXT NOT NULL CHECK(json_valid(profile)),
				trace TEXT NOT NULL CHECK(json_valid(trace))
			) STRICT;
			CREATE TABLE IF NOT EXISTS district_accounts (
				district_id TEXT PRIMARY KEY REFERENCES district_profiles(id) ON DELETE CASCADE,
				credential TEXT UNIQUE NOT NULL,
				ready INTEGER NOT NULL DEFAULT 0
			) STRICT;
			INSERT OR IGNORE INTO district_accounts(district_id,credential)
				SELECT id, lower(hex(randomblob(16))) FROM district_profiles;
			CREATE TRIGGER IF NOT EXISTS district_account AFTER INSERT ON district_profiles BEGIN
				INSERT INTO district_accounts(district_id,credential) VALUES(new.id,lower(hex(randomblob(16))));
			END;
			CREATE TABLE IF NOT EXISTS delivery_attempts (
				id INTEGER PRIMARY KEY,
				district_id TEXT NOT NULL REFERENCES district_profiles(id) ON DELETE CASCADE,
				export_id TEXT NOT NULL REFERENCES roster_exports(id) ON DELETE CASCADE,
				filename TEXT NOT NULL,
				started_at TEXT NOT NULL,
				completed_at TEXT,
				status TEXT NOT NULL DEFAULT 'Unconfirmed' CHECK(status IN ('Unconfirmed','Delivered','Failed')),
				error TEXT
			) STRICT;
			CREATE INDEX IF NOT EXISTS attempts_by_district ON delivery_attempts(district_id, export_id);
			CREATE TABLE IF NOT EXISTS pending_inbox_cleanup (
				district_id TEXT PRIMARY KEY,
				credential TEXT NOT NULL
			) STRICT;
			CREATE TABLE IF NOT EXISTS external_sftp (
				district_id TEXT PRIMARY KEY REFERENCES district_profiles(id) ON DELETE CASCADE,
				username TEXT UNIQUE,
				credential TEXT UNIQUE,
				previously_managed INTEGER NOT NULL DEFAULT 0
			) STRICT;
			ALTER TABLE delivery_attempts ADD COLUMN destination TEXT NOT NULL DEFAULT 'Local SFTPGo';
			PRAGMA user_version = 10;
			COMMIT;
		`);
				}
			} catch (cause) {
				database.exec('ROLLBACK');
				throw cause;
			}
		}
		return operation(database);
	} finally {
		database.close();
	}
}

export function listDistrictProfiles() {
	return withDatabase(
		(database) =>
			database
				.prepare(
					`
				SELECT id, name, json_array_length(settings, '$.schools') AS schoolCount
				FROM district_profiles
				ORDER BY name COLLATE NOCASE, id
			`
				)
				.all() as { id: string; name: string; schoolCount: number }[]
	);
}

export function getDistrictProfile(id: string): DistrictProfile | undefined {
	return withDatabase((database) => readDistrictProfile(database, id));
}

export function readDistrictProfile(
	database: DatabaseSync,
	id: string
): DistrictProfile | undefined {
	const row = database.prepare('SELECT name, settings FROM district_profiles WHERE id = ?').get(id);
	if (!row) return undefined;
	const settings = JSON.parse(String(row.settings)) as StoredDistrictSettings;
	const schools = settings.schools.map(({ courses, courseTitles, ...school }) => {
		if (school.courseDetails) return school;
		if (courseTitles) return { ...school, courseDetails: courseTitles.map((title) => ({ title })) };
		if (!courses?.length) return school;
		return {
			...school,
			counts: { ...school.counts, coursesPerSchool: courses.length },
			courseDetails: courses.map(({ title }) => ({ title }))
		};
	});
	return {
		...settings,
		schools,
		calendar: readCalendar(settings.calendar),
		name: String(row.name)
	};
}

export function createDistrictProfile(
	{ name, ...settings }: DistrictProfile,
	external = false
): string {
	const id = randomUUID();
	withDatabase((database) => {
		database.exec('BEGIN IMMEDIATE');
		try {
			database
				.prepare('INSERT INTO district_profiles (id, name, settings) VALUES (?, ?, ?)')
				.run(id, name, JSON.stringify(settings));
			if (external) database.prepare('INSERT INTO external_sftp(district_id) VALUES (?)').run(id);
			database.exec('COMMIT');
		} catch (cause) {
			database.exec('ROLLBACK');
			throw cause;
		}
	});
	return id;
}

export function updateDistrictProfile(id: string, { name, ...settings }: DistrictProfile): boolean {
	return withDatabase((database) => {
		const result = database
			.prepare('UPDATE district_profiles SET name = ?, settings = ? WHERE id = ?')
			.run(name, JSON.stringify(settings), id);
		return result.changes > 0;
	});
}

export function deleteDistrictProfile(id: string): void {
	withDatabase((db) => {
		db.exec('BEGIN IMMEDIATE');
		try {
			for (const table of [
				'receiver_observations',
				'bulk_omission_tests',
				'delta_exports',
				'exchange_exports',
				'export_rows',
				'export_files'
			]) {
				db.prepare(
					`DELETE FROM ${table}
					 WHERE export_id IN (SELECT id FROM roster_exports WHERE district_id = ?)`
				).run(id);
			}
			for (const table of [
				'roster_exports',
				'roster_scenarios',
				'generation_runs',
				'roster_snapshots'
			]) {
				db.prepare(`DELETE FROM ${table} WHERE district_id = ?`).run(id);
			}
			db.prepare(
				`INSERT INTO pending_inbox_cleanup(district_id, credential)
				 SELECT district_id, credential FROM district_accounts WHERE district_id = ?
				 AND district_id NOT IN (SELECT district_id FROM external_sftp WHERE previously_managed=0)`
			).run(id);
			db.prepare('DELETE FROM district_profiles WHERE id = ?').run(id);
			db.exec('COMMIT');
		} catch (cause) {
			db.exec('ROLLBACK');
			throw cause;
		}
	});
}

function readCalendar(calendar: StoredDistrictSettings['calendar']): AcademicCalendar {
	if (!calendar) return defaultCalendar;
	if ('terms' in calendar) return calendar;
	const { termTitle, termStartDate, termEndDate, ...year } = calendar;
	return { ...year, terms: [{ title: termTitle, startDate: termStartDate, endDate: termEndDate }] };
}
