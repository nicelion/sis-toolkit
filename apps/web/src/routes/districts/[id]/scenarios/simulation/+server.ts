import { error, json } from '@sveltejs/kit';
import { exportSimulation } from '#lib/server/simulation.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ params, url }) => {
	const revision = Number(url.searchParams.get('revision'));
	if (!Number.isSafeInteger(revision) || revision < 1) error(400, 'Choose a saved revision.');
	const simulation = exportSimulation(params.id, revision);
	if (!simulation) error(404, 'Roster revision not found.');
	return json(simulation, {
		headers: {
			'Cache-Control': 'no-store',
			'Content-Disposition': `attachment; filename="simulation-r${revision}.json"`
		}
	});
};
