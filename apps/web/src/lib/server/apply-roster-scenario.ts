import {
	applyScenario,
	compareRosters,
	type GeneratorDiagnostic,
	type Preview,
	type Snapshot
} from '@nicelion/oneroster-generator';
import { dependencyOrder, generatorOperation } from './generator-operations';
import { bulkFiles, rosterRows, type Roster } from '#lib/roster.js';
import { exportFiles } from '#lib/export-selection.js';
import type {
	RosterRecordChange,
	RosterScenario,
	RosterScenarioInput
} from '#lib/roster-scenario.js';
import { RosterInputError } from './district-roster';
import { selectDistrictDepartures } from './apply-district-departure';
import { terminalGrade } from '#lib/grade-progression.js';

type FormOperation = RosterScenario['operations'][number];

// Add the form's labels and selected IDs only after a rejected transition.
// Public diagnostics deliberately omit roster values.
function formDiagnostic(issue: GeneratorDiagnostic, operations: FormOperation[]) {
	const op = issue.operationIndex === undefined ? undefined : operations[issue.operationIndex];
	if (!op) return issue.message;
	if (op.kind === 'advance-grade' || op.kind === 'graduation') {
		const index = Number(issue.path?.match(/ids\[(\d+)\]$/)?.[1]);
		if (issue.code === 'graduation_required')
			return `Grade ${terminalGrade} requires an explicit Graduation choice for ${op.userIds[index]}.`;
		if (issue.code === 'ineligible_user')
			return `Choose students with an active student role on the Effective date. Choose Grade ${terminalGrade} students for Graduation.`;
	}
	if (issue.code === 'operation_conflict') {
		if (op.kind === 'departure') {
			const labels = {
				'school-transfer': 'School transfer',
				'class-placement': 'Class placement',
				'class-enrollment-change': 'Class enrollment change',
				'staff-role-change': 'Staff role change',
				access: 'Access-only change'
			};
			const related = operations.flatMap((other) =>
				'userId' in other && op.selectedUserIds.includes(other.userId)
					? [other.userId + ' · District departure · ' + labels[other.kind]]
					: []
			);
			if (related.length) return related.join(', ') + '. ' + issue.message;
		}
		if ('userId' in op) return op.userId + ' · ' + issue.message;
	}
	return [issue.path, issue.message].filter(Boolean).join(' · ');
}

export function applyRosterScenario(
	previous: Snapshot,
	input: RosterScenarioInput,
	modifiedAt: string
) {
	const source = rosterRows(previous.roster);
	const dates = { effectiveDate: input.effectiveDate, modifiedAt };
	if (!input.operations.length) throw new RosterInputError('Select at least one operation.');

	const operations = input.operations.map((op) =>
		op.kind === 'departure'
			? { ...op, selectedUserIds: selectDistrictDepartures(source, op, input.effectiveDate) }
			: op
	);
	const ordered = dependencyOrder(operations);
	const result = applyScenario(previous, { ...dates, operations: ordered.map(generatorOperation) });
	if (!result.valid)
		throw new RosterInputError(
			result.diagnostics.map((issue) => formDiagnostic(issue, ordered)).join(' ')
		);
	const preview = result.data;
	return {
		dataset: rosterRows(preview.snapshot.roster),
		snapshot: preview.snapshot,
		operations,
		generatorScenario: preview.scenario,
		resolvedOperations: preview.resolvedOperations,
		summary: preview.summary,
		changes: displayChanges(preview.changes)
	};
}

export function rosterRecordChanges(source: Roster, next: Roster) {
	const { changes } = compareRosters(bulkFiles(source), bulkFiles(next));
	return displayChanges(changes);
}

function displayChanges(changes: Preview['changes']) {
	return exportFiles.flatMap((file) =>
		changes
			.filter((change) => change.file === file + '.csv')
			.map((change) => ({ ...change, file }) as RosterRecordChange)
	);
}
