import { error, json } from '@sveltejs/kit';
import { getExportZip } from '#lib/server/roster-exports.js';
import { deliveryDestination, sendExport } from '#lib/server/send-export.js';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ params, request, url }) => {
	if (request.headers.get('origin') !== url.origin)
		error(403, 'Use the local app to send exports.');
	const body = await request.text();
	if (body && body !== deliveryDestination(params.id)) error(409, 'SFTP destination changed.');
	const archive = getExportZip(params.id, params.exportId);
	if (!archive) error(404, 'Export not found.');
	return json(await sendExport(params.id, params.exportId, archive));
};
