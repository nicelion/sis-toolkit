import { error } from '@sveltejs/kit';
import { directoryCsv } from '#lib/server/directory.js';
import { parseExportRevision } from '#lib/server/export-revision.js';
import { browseRoster } from '#lib/server/roster-browser.js';
import { getRosterSnapshot } from '#lib/server/roster-snapshots.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ params, url }) => {
	const query = url.searchParams;
	const revision = parseExportRevision(query.get('revision'));
	const source = revision && getRosterSnapshot(params.id, revision);
	if (!source) error(404, 'Roster revision not found.');
	const { directory, asOf, school } = browseRoster(
		source.dataset,
		query,
		source.snapshot.effectiveDate,
		source.snapshot,
		'all'
	);
	if (!directory || (query.has('scope') && !school)) error(404, 'Directory not found.');
	const filename = `${query.get('directory')}-r${revision}-${asOf}.csv`;
	return new Response(directoryCsv(directory), {
		headers: {
			'Content-Type': 'text/csv; charset=utf-8',
			'Content-Disposition': `attachment; filename="${filename}"`,
			'Cache-Control': 'no-store'
		}
	});
};
