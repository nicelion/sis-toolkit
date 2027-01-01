export const attempts = {
	initial: 'Initial import',
	replay: 'Replay'
} as const;

export const deliveryStatuses = {
	unknown: 'Unknown',
	delivered: 'Delivered',
	failed: 'Failed',
	'not-delivered': 'Not delivered'
} as const;

export const importOutcomes = {
	unknown: 'Unknown',
	'as-expected': 'As expected',
	unexpected: 'Unexpected'
} as const;

export const duplicateStatuses = {
	unknown: 'Unknown',
	no: 'No',
	yes: 'Yes'
} as const;

export const observationNoteLimit = 4_000;

export type ReceiverObservationInput = {
	attempt: keyof typeof attempts;
	deliveryStatus: keyof typeof deliveryStatuses;
	importOutcome: keyof typeof importOutcomes;
	comparisonExportId?: string;
	expected: string;
	observed: string;
	duplicateUsers: keyof typeof duplicateStatuses;
	duplicateAssignments: keyof typeof duplicateStatuses;
};
