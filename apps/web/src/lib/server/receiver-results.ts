import type { ReceiverObservationInput } from '#lib/receiver-results.js';
import { withDatabase } from './district-profiles';
import { RosterInputError } from './district-roster';

type ReceiverObservation = Omit<ReceiverObservationInput, 'comparisonExportId'> & {
	comparisonExportId: string | null;
	id: number;
	recordedAt: string;
};

export function readReceiverResults(districtId: string, exportId: string) {
	return withDatabase((db) => {
		const archive = db
			.prepare(
				`SELECT filename, source_revision AS revision
				 FROM roster_exports WHERE id = ? AND district_id = ?`
			)
			.get(exportId, districtId) as { filename: string; revision: number } | undefined;
		if (!archive) return;

		const observations = db
			.prepare(
				`SELECT id, comparison_export_id AS comparisonExportId, recorded_at AS recordedAt,
				 attempt, delivery_status AS deliveryStatus,
				 import_outcome AS importOutcome, expected, observed, duplicate_users AS duplicateUsers,
				 duplicate_assignments AS duplicateAssignments
				 FROM receiver_observations WHERE export_id = ? ORDER BY id`
			)
			.all(exportId) as ReceiverObservation[];

		return { archive, observations };
	});
}

export function saveReceiverObservation(
	districtId: string,
	exportId: string,
	input: ReceiverObservationInput
) {
	return withDatabase((db) => {
		const comparisonExportId = input.comparisonExportId ?? null;
		if (comparisonExportId) {
			const comparison = db
				.prepare('SELECT id FROM roster_exports WHERE district_id = ? AND id = ? AND id != ?')
				.get(districtId, comparisonExportId, exportId);
			if (!comparison) throw new RosterInputError('Choose another saved ZIP from this district.');
		}

		const result = db
			.prepare(
				`INSERT INTO receiver_observations (
					export_id, comparison_export_id, recorded_at, attempt, delivery_status, import_outcome, expected, observed,
					duplicate_users, duplicate_assignments
				 )
				 SELECT id, ?, ?, ?, ?, ?, ?, ?, ?, ? FROM roster_exports WHERE id = ? AND district_id = ?`
			)
			.run(
				comparisonExportId,
				new Date().toISOString(),
				input.attempt,
				input.deliveryStatus,
				input.importOutcome,
				input.expected,
				input.observed,
				input.duplicateUsers,
				input.duplicateAssignments,
				exportId,
				districtId
			);
		return result.changes > 0;
	});
}
