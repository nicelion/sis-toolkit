import type { ExchangeProfile, ExchangeTrace } from '@nicelion/oneroster-generator';
import type { Roster } from '#lib/roster.js';
import { withDatabase } from './district-profiles';

export function exchangeProfiles(id: string) {
	return withDatabase((db) =>
		db
			.prepare(
				`SELECT export_id AS id,name,profile,source_revision AS revision FROM exchange_exports JOIN roster_exports ON id=export_id WHERE district_id=? ORDER BY roster_exports.rowid DESC`
			)
			.all(id)
			.map((row) => ({
				id: String(row.id),
				name: String(row.name),
				profile: JSON.parse(String(row.profile)) as ExchangeProfile,
				revision: Number(row.revision)
			}))
	);
}

export function sourceRecords(roster: Roster, person: string | null, section: string | null) {
	const rows: { file: string; sourcedId: string; source: object }[] = [];
	function add(file: string, source: { sourcedId: string }) {
		rows.push({ file: file + '.csv', sourcedId: source.sourcedId, source });
	}
	if (person) {
		const user = roster.users.find((u) => u.sourcedId === person);
		if (!user) return [];
		add('users', user);
		for (const role of roster.roles) if (role.userSourcedId === person) add('roles', role);
	} else if (section) {
		const row = roster.classes.find((c) => c.sourcedId === section);
		if (!row) return [];
		add('classes', row);
		const course = roster.courses.find((c) => c.sourcedId === row.courseSourcedId);
		if (course) add('courses', course);
	} else return [];
	for (const seat of roster.enrollments)
		if (person ? seat.userSourcedId === person : seat.classSourcedId === section)
			add('enrollments', seat);
	return rows;
}

export function inspectExchange(exportId: string, records: ReturnType<typeof sourceRecords>) {
	if (!records.length) return [];
	return withDatabase((db) => {
		const archive = db
			.prepare('SELECT trace FROM exchange_exports WHERE export_id=?')
			.get(exportId);
		const trace = JSON.parse(String(archive!.trace)) as ExchangeTrace[];
		const keys = new Set(records.map((row) => row.file + ':' + row.sourcedId));
		const mapping = new Map(
			trace
				.filter((row) => keys.has(row.file + ':' + row.sourcedId))
				.map((row) => [row.file + ':' + row.sourcedId, row])
		);
		const cells = new Map<string, Record<string, string>>();
		// Look up the original parsed CSV cells, including blanks, for each mapped row.
		for (const file of new Set(records.map((r) => r.file))) {
			const ids = Array.from(mapping.values())
				.filter((row) => row.file === file)
				.flatMap((row) => row.exportedIds);
			if (!ids.length) continue;
			const info = db
				.prepare('SELECT headers FROM export_files WHERE export_id=? AND name=?')
				.get(exportId, file);
			const headers = JSON.parse(String(info!.headers)) as string[];
			const rows = db
				.prepare(
					`SELECT cells FROM export_rows WHERE export_id=? AND file=? AND json_extract(cells,?) IN (SELECT value FROM json_each(?))`
				)
				.all(exportId, file, '$[' + headers.indexOf('sourcedId') + ']', JSON.stringify(ids));
			for (const row of rows) {
				const values = JSON.parse(String(row.cells)) as string[];
				cells.set(
					file + ':' + values[headers.indexOf('sourcedId')],
					Object.fromEntries(headers.map((h, i) => [h, values[i]]))
				);
			}
		}
		return records.map(({ file, sourcedId }) => {
			const entry = mapping.get(file + ':' + sourcedId)!;
			return {
				file,
				sourcedId,
				omissions: entry.omissions,
				rows: entry.exportedIds.map((id) => cells.get(file + ':' + id)!)
			};
		});
	});
}
