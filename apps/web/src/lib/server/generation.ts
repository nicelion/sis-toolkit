import { withDatabase } from './district-profiles';
import { Worker } from 'node:worker_threads';
import type { GenerationRecipe, Snapshot, Result } from '@nicelion/oneroster-generator';
import type { DistrictProfile } from '#lib/district-profile.js';
import { districtConfig, requireResult, RosterInputError } from './district-roster';
import { saveBaseline } from './roster-exports';

type Message =
	| { phase: string }
	| { error: string }
	| { failure: Result<never> }
	| { snapshot: Snapshot; recipe: GenerationRecipe };
const jobs = new Map<string, { phase: string; cancel: () => void }>();
export function generationJob(key: string) {
	return jobs.get(key);
}

export async function generate(
	id: string,
	key: string,
	profile: DistrictProfile,
	review: string | null
) {
	if (jobs.has(key)) throw new RosterInputError('Generation already in progress.');
	const started = performance.now();
	const worker = new Worker('./src/lib/server/generation-worker.mjs', {
		workerData: { config: districtConfig(profile), review }
	});
	try {
		const result = await new Promise<{ snapshot: Snapshot; recipe: GenerationRecipe }>(
			(resolve, reject) => {
				const job = {
					phase: 'Planning roster',
					cancel: () => reject(new RosterInputError('Generation canceled. No records saved.'))
				};
				jobs.set(key, job);
				worker.once('error', reject);
				worker.once('exit', () => reject(new Error('Generation stopped unexpectedly.')));
				worker.on('message', (message: Message) => {
					if ('phase' in message) job.phase = message.phase;
					else if ('error' in message) reject(new RosterInputError(message.error));
					else if ('failure' in message) {
						try {
							requireResult(message.failure);
						} catch (error) {
							reject(error instanceof Error ? error : new Error('Generation failed.'));
						}
					} else resolve(message);
				});
			}
		);
		saveBaseline(id, result.snapshot, {
			profile,
			recipe: result.recipe,
			generationMs: performance.now() - started
		});
	} finally {
		jobs.delete(key);
		await worker.terminate();
	}
}

export function generationTiming(id: string) {
	return withDatabase(
		(db) =>
			db
				.prepare('SELECT generation_ms, persistence_ms FROM generation_runs WHERE district_id=?')
				.get(id) as { generation_ms: number; persistence_ms: number } | undefined
	);
}
