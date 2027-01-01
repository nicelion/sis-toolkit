import {
	compareRosters,
	simulationVersions,
	type Simulation,
	type SimulationStep
} from '@nicelion/oneroster-generator';
import { withDatabase } from './district-profiles';
import { readRosterSnapshot } from './roster-snapshots';

export function exportSimulation(id: string, revision: number): Simulation | undefined {
	return withDatabase((db) => {
		let current = readRosterSnapshot(db, id, revision);
		if (!current) return;
		const steps: SimulationStep[] = [];
		// Migrated revisions without replay metadata remain usable as snapshot starts.
		while (
			current.generatorScenario &&
			current.resolvedOperations &&
			!current.historicalSettingsUnknown
		) {
			const previous = readRosterSnapshot(db, id, current.revision - 1);
			if (!previous || previous.snapshot.revisionId !== current.snapshot.parentId)
				throw new Error('Inconsistent roster history.');
			const { generatorScenario, resolvedOperations, snapshot } = current;
			const operations = generatorScenario.operations.map((operation, index) => {
				if ('users' in operation) {
					const resolved = resolvedOperations[index];
					if (!resolved || !('users' in resolved) || !resolved.users.resolvedIds)
						throw new Error('Missing saved user selection.');
					operation.users.resolvedIds = resolved.users.resolvedIds;
				}
				return operation;
			});
			steps.push({
				...generatorScenario,
				operations,
				expect: compareRosters(previous.snapshot.roster, snapshot.roster).summary,
				expectRevisionId: snapshot.revisionId
			});
			current = previous;
		}
		return {
			schemaVersion: 1,
			versions: simulationVersions,
			start: { kind: 'snapshot', snapshot: current.snapshot },
			steps: steps.reverse()
		};
	});
}
