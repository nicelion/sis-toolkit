import { error } from '@sveltejs/kit';
import { withDatabase } from '#lib/server/district-profiles.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ params }) => {
	const row = withDatabase((db) =>
		db.prepare('SELECT recipe FROM generation_runs WHERE district_id=?').get(params.id)
	);
	if (!row) error(404, 'Generation recipe not found.');
	return new Response(String(row.recipe), {
		headers: {
			'Content-Type': 'application/json',
			'Content-Disposition': 'attachment; filename="generation-recipe.json"'
		}
	});
};
