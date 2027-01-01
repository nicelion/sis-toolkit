import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { restoreRevision, type Snapshot } from '@nicelion/oneroster-generator';
import type { DistrictProfile } from '#lib/district-profile.js';
import { exportFiles, type FileCounts } from '#lib/export-selection.js';
import type { Roster } from '#lib/roster.js';
import type { RosterScenario } from '#lib/roster-scenario.js';
import { districtBulk, requireResult, savedBaseline } from './district-roster';
import { dependencyOrder, generatorOperation } from './generator-operations';

function backupDatabase(filename: string) {
	// A separate reader sees all committed pages (including WAL) while the writer
	// holds BEGIN IMMEDIATE. Never overwrite a backup from an earlier attempt.
	const reader = new DatabaseSync(filename, { readOnly: true });
	try {
		const backup = filename + '.v2-backup';
		reader.prepare('VACUUM INTO ?').run(existsSync(backup) ? backup + '-' + randomUUID() : backup);
	} finally {
		reader.close();
	}
}

export function migrateDistricts(
	db: DatabaseSync,
	filename: string,
	readProfile: (db: DatabaseSync, id: string) => DistrictProfile | undefined
) {
	backupDatabase(filename);
	db.exec(`
		ALTER TABLE roster_snapshots ADD COLUMN historical_settings_unknown INTEGER NOT NULL DEFAULT 0;
		ALTER TABLE roster_scenarios ADD COLUMN generator_scenario TEXT;
		ALTER TABLE roster_scenarios ADD COLUMN resolved_operations TEXT;
	`);
	const load = db.prepare(`
		SELECT dataset,file_counts,source_revision,effective_date,modified_at,operations
		FROM roster_snapshots LEFT JOIN roster_scenarios USING (district_id,revision)
		WHERE district_id=? AND revision=?`);
	const store = db.prepare(
		'UPDATE roster_snapshots SET dataset=?, historical_settings_unknown=1 WHERE district_id=? AND revision=?'
	);
	const saveOperations = db.prepare(
		'UPDATE roster_scenarios SET operations=?, generator_scenario=? WHERE district_id=? AND revision=?'
	);
	for (const { id } of db.prepare('SELECT id FROM district_profiles').all() as { id: string }[]) {
		const profile = readProfile(db, id)!;
		const revisions = db
			.prepare('SELECT revision FROM roster_snapshots WHERE district_id=? ORDER BY revision')
			.all(id);
		let previous: Snapshot | undefined;
		for (const [index, { revision }] of revisions.entries()) {
			const row = load.get(id, revision)!;
			if (revision !== index + 1 || row.source_revision !== (index || null))
				throw new Error('Invalid saved roster revision chain.');
			const roster = JSON.parse(String(row.dataset)) as Roster;
			const counts = JSON.parse(String(row.file_counts)) as FileCounts;
			if (
				exportFiles.some(
					(file) => !Array.isArray(roster[file]) || roster[file].length !== counts[file]
				)
			)
				throw new Error('Inconsistent saved roster counts.');
			if (!previous) {
				previous = savedBaseline(profile, roster);
				profile.sourcedId = previous.settings.district!.sourcedId!;
				for (const school of profile.schools) {
					if (!school.sourcedId)
						school.sourcedId =
							previous.settings.schools.find((plan) => plan.name === school.name)?.sourcedId ?? '';
				}
			} else {
				const operations = JSON.parse(String(row.operations)) as RosterScenario['operations'];
				if (!Array.isArray(operations) || !operations.length)
					throw new Error('Missing saved operations.');
				const ordered = dependencyOrder(operations);
				const translated = ordered.map(generatorOperation);
				const dates = {
					effectiveDate: String(row.effective_date),
					modifiedAt: String(row.modified_at)
				};
				const scenario = translated.every((op) => op !== undefined)
					? { ...dates, operations: translated }
					: undefined;
				saveOperations.run(JSON.stringify(ordered), JSON.stringify(scenario) ?? null, id, revision);
				previous = requireResult(
					restoreRevision(districtBulk(roster), previous.config, {
						previous,
						...dates
					})
				);
			}
			store.run(JSON.stringify(previous), id, revision);
		}
		const { name, ...settings } = profile;
		db.prepare('UPDATE district_profiles SET name=?,settings=? WHERE id=?').run(
			name,
			JSON.stringify(settings),
			id
		);
	}
	if (db.prepare('PRAGMA foreign_key_check').get())
		throw new Error('Broken district history references.');
}
