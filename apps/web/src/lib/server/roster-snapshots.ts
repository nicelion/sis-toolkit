import type { DatabaseSync } from 'node:sqlite';
import { openDistrict, type Scenario, type Operation } from '@nicelion/oneroster-generator';
import { requireResult } from './district-roster';
import { rosterRows } from '#lib/roster.js';
import type { FileCounts } from '#lib/export-selection.js';
import type { RosterScenario } from '#lib/roster-scenario.js';
import { withDatabase } from './district-profiles';

type RevisionRow = {
	revision: number;
	sourceRevision: number | null;
	effectiveDate: string | null;
	modifiedAt: string | null;
	operations: string | null;
};

const revisionColumns = `
	snapshots.revision, scenarios.source_revision AS sourceRevision,
	scenarios.effective_date AS effectiveDate, scenarios.modified_at AS modifiedAt, scenarios.operations
`;

const revisionsFrom = `
	FROM roster_snapshots AS snapshots
	LEFT JOIN roster_scenarios AS scenarios USING (district_id, revision)
	WHERE snapshots.district_id = ?
`;

function revisionInfo(row: RevisionRow): { revision: number; scenario?: RosterScenario } {
	const { revision, sourceRevision, effectiveDate, modifiedAt, operations } = row;
	if (
		sourceRevision === null ||
		effectiveDate === null ||
		modifiedAt === null ||
		operations === null
	) {
		return { revision };
	}
	return {
		revision,
		scenario: {
			sourceRevision,
			effectiveDate,
			modifiedAt,
			operations: JSON.parse(operations) as RosterScenario['operations']
		}
	};
}

export function listRosterRevisions(districtId: string) {
	return withDatabase((db) => {
		const rows = db
			.prepare(`SELECT ${revisionColumns} ${revisionsFrom} ORDER BY snapshots.revision DESC`)
			.all(districtId) as RevisionRow[];
		return rows.map(revisionInfo);
	});
}

export function getRosterSnapshot(districtId: string, revision?: number) {
	return withDatabase((db) => readRosterSnapshot(db, districtId, revision));
}

export function readRosterSnapshot(db: DatabaseSync, districtId: string, revision?: number) {
	const columns = `SELECT ${revisionColumns}, snapshots.dataset, snapshots.historical_settings_unknown, scenarios.generator_scenario, scenarios.resolved_operations, snapshots.file_counts AS counts`;
	const row = (
		revision === undefined
			? db
					.prepare(`${columns} ${revisionsFrom} ORDER BY snapshots.revision DESC LIMIT 1`)
					.get(districtId)
			: db
					.prepare(`${columns} ${revisionsFrom} AND snapshots.revision = ?`)
					.get(districtId, revision)
	) as
		| (RevisionRow & {
				dataset: string;
				historical_settings_unknown: number;
				generator_scenario: string | null;
				resolved_operations: string | null;
				counts: string;
		  })
		| undefined;
	if (!row) return;
	const snapshot = requireResult(openDistrict(JSON.parse(row.dataset))).current;
	if (snapshot.revision + 1 !== row.revision)
		throw new Error('Inconsistent saved roster revision.');
	return {
		...revisionInfo(row),
		snapshot,
		dataset: rosterRows(snapshot.roster),
		historicalSettingsUnknown: Boolean(row.historical_settings_unknown),
		generatorScenario: row.generator_scenario
			? (JSON.parse(row.generator_scenario) as Scenario)
			: undefined,
		resolvedOperations: row.resolved_operations
			? (JSON.parse(row.resolved_operations) as Operation[])
			: undefined,
		counts: JSON.parse(row.counts) as FileCounts
	};
}
