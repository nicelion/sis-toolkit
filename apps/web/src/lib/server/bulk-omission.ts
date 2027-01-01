import { generateBulkOmission, type Snapshot } from '@nicelion/oneroster-generator';
import type { Roster } from '#lib/roster.js';
import { requireResult, RosterInputError } from './district-roster';

type User = Pick<Roster['users'][number], 'sourcedId' | 'givenName' | 'familyName'>;

export function omissionUser({ sourcedId, givenName, familyName }: User) {
	return { sourcedId: String(sourcedId), name: `${givenName} ${familyName}` };
}

export type BulkOmission = {
	user: ReturnType<typeof omissionUser>;
	omitted: { file: 'users' | 'roles' | 'enrollments'; sourcedId: string }[];
	agentReferences: { sourcedId: string; before: string[]; after: string[] }[];
};

export function omitUser(source: Snapshot, userId: string) {
	const user = source.roster.files['users.csv']?.rows.find(({ sourcedId }) => sourcedId === userId);
	if (!user) throw new RosterInputError('The user is absent from this Roster snapshot.');
	const { roster, changes } = requireResult(generateBulkOmission(source, userId));
	const details: BulkOmission = {
		user: omissionUser(user),
		omitted: [],
		agentReferences: []
	};
	for (const file of ['users', 'roles', 'enrollments'] as const) {
		for (const change of changes) {
			if (change.file === file + '.csv' && !change.after)
				details.omitted.push({ file, sourcedId: change.sourcedId });
		}
	}
	for (const { file, sourcedId, before, after } of changes) {
		if (
			file === 'users.csv' &&
			before &&
			'agentSourcedIds' in before &&
			after &&
			'agentSourcedIds' in after
		) {
			details.agentReferences.push({
				sourcedId,
				before: before.agentSourcedIds ?? [],
				after: after.agentSourcedIds ?? []
			});
		}
	}
	return { roster, details };
}
