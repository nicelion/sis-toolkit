import { resolve } from '$app/paths';
import { error, fail, redirect } from '@sveltejs/kit';
import {
	attempts,
	deliveryStatuses,
	duplicateStatuses,
	importOutcomes,
	observationNoteLimit
} from '#lib/receiver-results.js';
import { RosterInputError } from '#lib/server/district-roster.js';
import { readReceiverResults, saveReceiverObservation } from '#lib/server/receiver-results.js';
import { listExports } from '#lib/server/roster-exports.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ params }) => {
	const results = readReceiverResults(params.id, params.exportId);
	if (!results) error(404, 'Export not found.');

	const comparisons = listExports(params.id).filter(({ id }) => id !== params.exportId);
	return { ...results, params, comparisons };
};

function readText(form: FormData, field: string) {
	const value = form.get(field);
	return typeof value === 'string' ? value.trim() : '';
}

function isChoice<Choices extends Record<string, string>>(
	choices: Choices,
	value: string
): value is keyof Choices & string {
	return Object.hasOwn(choices, value);
}

export const actions = {
	default: async ({ params, request }) => {
		const form = await request.formData();
		const attempt = readText(form, 'attempt');
		const deliveryStatus = readText(form, 'deliveryStatus');
		const importOutcome = readText(form, 'importOutcome');
		const expected = readText(form, 'expected');
		const observed = readText(form, 'observed');
		const duplicateUsers = readText(form, 'duplicateUsers');
		const duplicateAssignments = readText(form, 'duplicateAssignments');
		const comparisonExportId = readText(form, 'comparisonExportId');
		const values = {
			attempt,
			deliveryStatus,
			importOutcome,
			expected,
			observed,
			duplicateUsers,
			duplicateAssignments,
			comparisonExportId
		};

		if (
			!isChoice(attempts, attempt) ||
			!isChoice(deliveryStatuses, deliveryStatus) ||
			!isChoice(importOutcomes, importOutcome) ||
			!isChoice(duplicateStatuses, duplicateUsers) ||
			!isChoice(duplicateStatuses, duplicateAssignments)
		) {
			return fail(400, { error: 'Choose an available option for each status.', values });
		}
		if (!expected) return fail(400, { error: 'Enter the expected receiver behavior.', values });
		if (expected.length > observationNoteLimit || observed.length > observationNoteLimit) {
			return fail(400, {
				error: `Limit each note to ${observationNoteLimit.toLocaleString()} characters.`,
				values
			});
		}

		try {
			const saved = saveReceiverObservation(params.id, params.exportId, {
				attempt,
				deliveryStatus,
				importOutcome,
				expected,
				observed,
				duplicateUsers,
				duplicateAssignments,
				comparisonExportId: comparisonExportId || undefined
			});
			if (!saved) error(404, 'Export not found.');
		} catch (cause) {
			if (cause instanceof RosterInputError) return fail(400, { error: cause.message, values });
			throw cause;
		}

		redirect(303, resolve('/districts/[id]/exports/[exportId]/receiver-results', params));
	}
} satisfies Actions;
