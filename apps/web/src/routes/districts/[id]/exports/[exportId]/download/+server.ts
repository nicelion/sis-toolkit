import { error } from '@sveltejs/kit';
import { getExportZip } from '#lib/server/roster-exports.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ params }) => {
	const archive = getExportZip(params.id, params.exportId);
	if (!archive) error(404, 'Export not found.');
	return new Response(archive.zip, {
		headers: {
			'Content-Type': 'application/zip',
			'Content-Disposition': `attachment; filename="${archive.filename}"`,
			'Content-Length': String(archive.zip.byteLength)
		}
	});
};
