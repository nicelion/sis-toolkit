import { json } from '@sveltejs/kit';
import { generationJob } from '#lib/server/generation.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ params, url }) =>
	json(generationJob(params.id + '/' + url.searchParams.get('job'))?.phase ?? null, {
		headers: { 'cache-control': 'no-store' }
	});
export const POST: RequestHandler = ({ params, url }) => {
	generationJob(params.id + '/' + url.searchParams.get('job'))?.cancel();
	return new Response(null, { status: 204 });
};
