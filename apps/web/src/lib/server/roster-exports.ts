import { isDeepStrictEqual } from 'node:util';
import type { GenerationRecipe } from '@nicelion/oneroster-generator';
import type { DistrictProfile } from '#lib/district-profile.js';
import {
	generateExchange,
	type ExchangeProfile,
	type ExchangeTrace,
	generateDelta,
	type Snapshot
} from '@nicelion/oneroster-generator';
import { createOneRoster, type AuthoredFileSet } from '@nicelion/oneroster';
import { randomUUID } from 'node:crypto';
import { bulkFiles, rosterRows, type Roster } from '#lib/roster.js';
import {
	exportFiles,
	resolveExportFiles,
	type ExportFile,
	type FileCounts
} from '#lib/export-selection.js';
import { omissionUser, omitUser, type BulkOmission } from './bulk-omission';
import { readDistrictProfile, withDatabase } from './district-profiles';
import { requireResult, binding, RosterInputError, validationMessage } from './district-roster';
import { getRosterSnapshot } from './roster-snapshots';

export function saveBaseline(
	districtId: string,
	snapshot: Snapshot,
	run?: { profile: DistrictProfile; recipe: GenerationRecipe; generationMs: number }
) {
	const start = performance.now();
	const dataset = rosterRows(snapshot.roster);
	const counts = Object.fromEntries(exportFiles.map((file) => [file, dataset[file].length]));
	withDatabase((db) => {
		db.exec('BEGIN IMMEDIATE');
		try {
			const profile = readDistrictProfile(db, districtId);
			if (!profile) throw new RosterInputError('District profile not found.');
			if (run && !isDeepStrictEqual(profile, run.profile))
				throw new RosterInputError('District settings changed. Preview the roster again.');
			const insert = db
				.prepare(
					`INSERT INTO roster_snapshots (district_id, revision, dataset, file_counts)
			 VALUES (?, 1, ?, ?) ON CONFLICT(district_id, revision) DO NOTHING`
				)
				.run(districtId, JSON.stringify(snapshot), JSON.stringify(counts));
			if (!insert.changes) throw new RosterInputError('A baseline already exists.');
			if (run) {
				const recipe = JSON.stringify(run.recipe);
				db.prepare(
					'INSERT INTO generation_runs (district_id,revision,recipe,generation_ms,persistence_ms) VALUES (?,1,?,?,?)'
				).run(districtId, recipe, run.generationMs, performance.now() - start);
			}
			db.exec('COMMIT');
		} catch (error) {
			db.exec('ROLLBACK');
			throw error;
		}
	});
}

export function getBaselineCounts(districtId: string): FileCounts | undefined {
	return withDatabase((db) => {
		const row = db
			.prepare('SELECT file_counts FROM roster_snapshots WHERE district_id = ? AND revision = 1')
			.get(districtId);
		return row ? (JSON.parse(String(row.file_counts)) as FileCounts) : undefined;
	});
}

export function listExports(districtId: string) {
	return withDatabase(
		(db) =>
			db
				.prepare(
					`SELECT id, filename, created_at AS createdAt, source_revision AS revision, previous_revision AS previousRevision
			 FROM roster_exports LEFT JOIN delta_exports ON export_id = id
			 WHERE roster_exports.district_id = ? ORDER BY created_at DESC, roster_exports.rowid DESC`
				)
				.all(districtId) as {
				id: string;
				filename: string;
				createdAt: string;
				revision: number;
				previousRevision: number | null;
			}[]
	);
}

function getExportSource(districtId: string, revision?: number) {
	const source = getRosterSnapshot(districtId, revision);
	if (!source) {
		throw new RosterInputError(
			revision === undefined
				? 'Generate the baseline roster first.'
				: `Roster revision ${revision} not found.`
		);
	}
	return source;
}

export function saveBulkExport(districtId: string, requested?: ExportFile[], revision?: number) {
	const source = getExportSource(districtId, revision);
	const { dataset } = source;
	if (requested) {
		const included = resolveExportFiles(requested);
		if (!included.size) throw new RosterInputError('Select at least one file with roster records.');
		for (const file of included) {
			if (dataset[file].length === 0) {
				throw new RosterInputError(`${file}.csv has no records in this roster.`);
			}
		}
		for (const file of exportFiles) {
			if (!included.has(file)) dataset[file] = [];
		}
	}
	return saveExportArchive(
		districtId,
		source.revision,
		dataset,
		requested
			? {
					customFiles: true,
					roster: { ...bulkFiles(dataset), manifest: source.snapshot.roster.manifest }
				}
			: { roster: source.snapshot.roster }
	);
}

export function saveDeltaExport(districtId: string, previousRevision: number, revision: number) {
	const previous = getExportSource(districtId, previousRevision);
	const current = getExportSource(districtId, revision);
	const delta = generateDelta(previous.snapshot, current.snapshot);
	if (!delta.valid)
		throw new RosterInputError(delta.diagnostics.find((d) => d.severity === 'error')!.message);
	return saveExportArchive(districtId, revision, current.dataset, {
		previousRevision,
		receiver: previous.snapshot,
		exchange: delta.data
	});
}

function publishedUserIds(districtId: string) {
	return withDatabase((db) => {
		const rows = db
			.prepare(
				`SELECT DISTINCT json_extract(row.cells, '$[' || header.key || ']') AS sourcedId
			 FROM roster_exports AS archive
			 JOIN export_files AS file ON file.export_id = archive.id AND file.name = 'users.csv'
			 JOIN json_each(file.headers) AS header ON header.value = 'sourcedId'
			 JOIN export_rows AS row ON row.export_id = archive.id AND row.file = file.name
			 LEFT JOIN bulk_omission_tests AS omission ON omission.export_id = archive.id
			 LEFT JOIN delta_exports AS delta ON delta.export_id = archive.id
			 WHERE archive.district_id = ? AND omission.export_id IS NULL AND delta.export_id IS NULL`
			)
			.all(districtId);
		return new Set(rows.map(({ sourcedId }) => String(sourcedId)));
	});
}

export function getBulkOmissionUsers(districtId: string, revision: number) {
	const { dataset } = getExportSource(districtId, revision);
	const published = publishedUserIds(districtId);
	return dataset.users
		.filter(({ sourcedId }) => published.has(sourcedId))
		.map(omissionUser)
		.sort(
			(left, right) =>
				left.name.localeCompare(right.name) || left.sourcedId.localeCompare(right.sourcedId)
		);
}

function buildBulkOmission(districtId: string, revision: number, userId: string) {
	const source = getExportSource(districtId, revision);
	if (!publishedUserIds(districtId).has(userId)) {
		throw new RosterInputError('Choose a user included in a saved Bulk export.');
	}
	return { dataset: source.dataset, ...omitUser(source.snapshot, userId) };
}

export function previewBulkOmission(districtId: string, revision: number, userId: string) {
	return buildBulkOmission(districtId, revision, userId).details;
}

export function saveBulkOmission(districtId: string, revision: number, userId: string) {
	const { dataset, details, roster } = buildBulkOmission(districtId, revision, userId);
	return saveExportArchive(districtId, revision, dataset, { omission: details, roster });
}

export function saveProjection(
	districtId: string,
	revision: number,
	name: string,
	profile: ExchangeProfile
) {
	const source = getExportSource(districtId, revision);
	const { roster, trace } = requireResult(generateExchange(source.snapshot, profile));
	return saveExportArchive(districtId, revision, source.dataset, {
		roster,
		projection: { name, profile, trace }
	});
}

function saveExportArchive(
	districtId: string,
	revision: number,
	dataset: Roster,
	test:
		| {
				projection: { name: string; profile: ExchangeProfile; trace: ExchangeTrace[] };
				roster: AuthoredFileSet;
		  }
		| { omission: BulkOmission; roster: AuthoredFileSet }
		| { customFiles?: true; roster: AuthoredFileSet }
		| { previousRevision: number; receiver: Snapshot; exchange: AuthoredFileSet }
) {
	const district = dataset.orgs.find((org) => org.type === 'district');
	const districtSlug =
		(district?.name ?? '')
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/^-|-$/g, '')
			.slice(0, 80) || 'district';
	const delta = 'exchange' in test ? test : undefined;
	const writer = delta
		? createOneRoster({ version: '1.2', receiverSnapshot: delta.receiver.roster })
		: binding;
	const written = writer.write('exchange' in test ? test.exchange : test.roster, 'zip');
	if (!written.valid) throw new RosterInputError(validationMessage(written.diagnostics));
	const zip = written.data;
	const parsed = writer.parse(zip, { includeCsv: true });
	if (!parsed.valid) throw new RosterInputError(validationMessage(parsed.diagnostics));

	const id = randomUUID();
	const createdAt = new Date().toISOString();
	const omission = 'omission' in test ? test.omission : undefined;
	const kind = delta
		? 'delta'
		: omission
			? 'bulk-omission'
			: 'projection' in test
				? 'bulk-exchange'
				: 'customFiles' in test
					? 'bulk-custom-files'
					: 'bulk';
	const filename = `${districtSlug}-${kind}-${id.slice(0, 8)}.zip`;
	withDatabase((db) => {
		db.exec('BEGIN');
		try {
			db.prepare(
				`INSERT INTO roster_exports (id, district_id, source_revision, created_at, filename, zip)
				 VALUES (?, ?, ?, ?, ?, ?)`
			).run(id, districtId, revision, createdAt, filename, zip);
			if ('projection' in test) {
				const { name, profile, trace } = test.projection;
				db.prepare(
					'INSERT INTO exchange_exports (export_id,name,profile,trace) VALUES (?,?,?,?)'
				).run(id, name, JSON.stringify(profile), JSON.stringify(trace));
			}
			if (delta)
				db.prepare(
					'INSERT INTO delta_exports (export_id,district_id,previous_revision) VALUES (?,?,?)'
				).run(id, districtId, delta.previousRevision);
			if (omission) {
				db.prepare('INSERT INTO bulk_omission_tests (export_id, details) VALUES (?, ?)').run(
					id,
					JSON.stringify(omission)
				);
			}
			const insertFile = db.prepare(
				`INSERT INTO export_files (export_id, position, name, headers, row_count) VALUES (?, ?, ?, ?, ?)`
			);
			const insertRow = db.prepare(
				`INSERT INTO export_rows (export_id, file, row_number, cells) VALUES (?, ?, ?, ?)`
			);
			// The preview preserves the exact CSV cells, including blank and list fields.
			for (const [position, { name, headers, rows }] of parsed.data.csv!.entries()) {
				insertFile.run(id, position, name, JSON.stringify(headers), rows.length);
				for (const [index, row] of rows.entries())
					insertRow.run(id, name, index, JSON.stringify(row));
			}
			db.exec('COMMIT');
		} catch (error) {
			db.exec('ROLLBACK');
			throw error;
		}
	});
	return id;
}

const pageSize = 100;

export function readExportPreview(
	districtId: string,
	id: string,
	requestedFile: string | null,
	requestedPage: number,
	search: string
) {
	return withDatabase((db) => {
		const record = db
			.prepare(
				`SELECT filename, created_at AS createdAt, source_revision AS revision, previous_revision AS previousRevision, details
			 FROM roster_exports LEFT JOIN bulk_omission_tests ON bulk_omission_tests.export_id = id
			 LEFT JOIN delta_exports ON delta_exports.export_id = id WHERE id = ? AND roster_exports.district_id = ?`
			)
			.get(id, districtId) as
			| {
					filename: string;
					createdAt: string;
					revision: number;
					previousRevision: number | null;
					details: string | null;
			  }
			| undefined;
		if (!record) return;
		const { details, ...archive } = record;
		const files = db
			.prepare(
				`SELECT name, headers, row_count AS rowCount
			 FROM export_files WHERE export_id = ? ORDER BY position`
			)
			.all(id) as { name: string; headers: string; rowCount: number }[];
		const file = requestedFile ? files.find(({ name }) => name === requestedFile) : files[0];
		if (!file) return;
		const filter = `export_id = ? AND file = ? AND EXISTS
			(SELECT 1 FROM json_each(cells) WHERE instr(lower(value), lower(?)) > 0)`;
		const matching = search
			? Number(
					db
						.prepare(`SELECT count(*) AS count FROM export_rows WHERE ${filter}`)
						.get(id, file.name, search)?.count
				)
			: file.rowCount;
		const pageCount = Math.max(1, Math.ceil(matching / pageSize));
		const page = Math.min(requestedPage, pageCount);
		const offset = (page - 1) * pageSize;
		const rows = search
			? db
					.prepare(
						`SELECT cells FROM export_rows WHERE ${filter} ORDER BY row_number LIMIT ? OFFSET ?`
					)
					.all(id, file.name, search, pageSize, offset)
			: db
					.prepare(
						`SELECT cells FROM export_rows WHERE export_id = ? AND file = ? AND row_number >= ?
					 ORDER BY row_number LIMIT ?`
					)
					.all(id, file.name, offset, pageSize);
		return {
			archive: {
				...archive,
				omission: details ? (JSON.parse(details) as BulkOmission) : undefined
			},
			files: files.map(({ name, rowCount }) => ({ name, rowCount })),
			file: file.name,
			headers: JSON.parse(file.headers) as string[],
			rows: rows.map(({ cells }) => JSON.parse(String(cells)) as string[]),
			rowCount: file.rowCount,
			matching,
			page,
			pageCount,
			pageSize,
			search
		};
	});
}

export function getExportZip(districtId: string, id: string) {
	return withDatabase(
		(db) =>
			db
				.prepare('SELECT filename, zip FROM roster_exports WHERE id = ? AND district_id = ?')
				.get(id, districtId) as { filename: string; zip: Uint8Array<ArrayBuffer> } | undefined
	);
}
