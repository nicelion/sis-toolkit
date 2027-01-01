import { parentPort, workerData } from 'node:worker_threads';
import {
	previewGeneration,
	createGenerationRecipe,
	materializePlan
} from '@nicelion/oneroster-generator';

/** @param {{config: import('@nicelion/oneroster-generator').DistrictConfig,review:string|null}} input */
function generate({ config, review }) {
	const plan = previewGeneration(config);
	if (!plan.valid) return { failure: plan };
	if (review !== null && review !== plan.data.revisionId)
		return { error: 'District settings changed. Preview the roster again.' };
	parentPort?.postMessage({ phase: 'Generating and validating records' });
	const recipe = createGenerationRecipe(plan.data);
	if (!recipe.valid) return { failure: recipe };
	const snapshot = materializePlan(plan.data, config);
	if (!snapshot.valid) return { failure: snapshot };
	return { snapshot: snapshot.data, recipe: recipe.data };
}
// eslint-disable-next-line @typescript-eslint/no-unsafe-argument -- Node types workerData as any. Only generation.ts creates this worker.
parentPort?.postMessage(generate(workerData));
