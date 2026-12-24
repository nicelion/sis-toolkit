import { deliveryAttempts, deliveryDestination } from '#lib/server/send-export.js';
import { error } from '@sveltejs/kit';
import { readExportPreview } from '#lib/server/roster-exports.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ params, url }) => {
	const page = Number(url.searchParams.get('page'));
	const preview = readExportPreview(
		params.id,
		params.exportId,
		url.searchParams.get('file'),
		Number.isSafeInteger(page) && page >= 1 ? page : 1,
		(url.searchParams.get('q') ?? '').trim().slice(0, 200)
	);
	if (!preview) error(404, 'Export or CSV file not found.');
	return {
		...preview,
		params,
		destination: deliveryDestination(params.id),
		attempts: deliveryAttempts(params.id, params.exportId)
	};
};
