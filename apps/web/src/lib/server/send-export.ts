import { createHash, randomUUID } from 'node:crypto';
import { linkSync, lstatSync, unlinkSync } from 'node:fs';
import { join, basename } from 'node:path';
import { promisify } from 'node:util';
import { districtCredentials, provisionDistrict } from './district-accounts';
import { withDatabase } from './district-profiles';
import { directory, districtInbox, withSftp } from './sftp';

function digest(bytes: Uint8Array) {
	return createHash('sha256').update(bytes).digest('hex');
}

export type DeliveryAttempt = {
	id: number;
	exportId: string;
	filename: string;
	startedAt: string;
	completedAt: string | null;
	status: 'Failed' | 'Delivered' | 'Unconfirmed';
	error: string | null;
};

export function deliveryAttempts(id: string, exportId?: string) {
	return withDatabase(
		(db) =>
			db
				.prepare(
					`SELECT id, export_id AS exportId, filename, started_at AS startedAt,
					 completed_at AS completedAt,status,error FROM delivery_attempts
					 WHERE district_id=? AND (? IS NULL OR export_id=?) ORDER BY id DESC`
				)
				.all(id, exportId ?? null, exportId ?? null) as DeliveryAttempt[]
	);
}

const pending = new Map<string, ReturnType<typeof publish>>();

export async function sendExport(
	id: string,
	exportId: string,
	archive: { filename: string; zip: Uint8Array }
) {
	const attempt = withDatabase(
		(db) =>
			db
				.prepare(
					`INSERT INTO delivery_attempts
					 (district_id,export_id,filename,started_at) VALUES (?,?,?,?)`
				)
				.run(id, exportId, archive.filename, new Date().toISOString()).lastInsertRowid
	);
	// SFTPGo enforces one writable session per district, including external clients.
	const previous = pending.get(id);
	const current = previous ? previous.then(() => publish(id, archive)) : publish(id, archive);
	pending.set(id, current);
	const result = await current.finally(() => {
		if (pending.get(id) === current) pending.delete(id);
	});
	withDatabase((db) =>
		db
			.prepare(
				'UPDATE delivery_attempts SET status=?,completed_at=?,error=? WHERE id=? AND export_id=?'
			)
			.run(
				result.status,
				result.completedAt ?? new Date().toISOString(),
				result.error ?? null,
				attempt,
				exportId
			)
	);
	return result;
}

async function publish(id: string, { filename, zip }: { filename: string; zip: Uint8Array }) {
	let status: DeliveryAttempt['status'] = 'Failed';
	let message = 'Check the district account and run pnpm sftp:up before retrying.';
	try {
		if (
			filename !== basename(filename) ||
			!filename.endsWith('.zip') ||
			!(await provisionDistrict(id))
		)
			return { status: 'Failed', error: message };
		const credentials = districtCredentials(id);
		message =
			'Check the SFTP host key and district login, then disconnect other district clients before retrying.';
		await withSftp(credentials, async (sftp) => {
			let disconnected = false;
			sftp.once('close', () => {
				disconnected = true;
			});
			const temporary = randomUUID() + '.part';
			const home = districtInbox(id).path;
			message = 'SFTP upload failed. Check inbox permissions and available space.';
			const handle = await promisify(sftp.open.bind(sftp))('/' + temporary, 'wx');
			try {
				try {
					await promisify(sftp.write.bind(sftp))(handle, Buffer.from(zip), 0, zip.length, 0);
				} finally {
					if (!disconnected) await promisify(sftp.close.bind(sftp))(handle);
				}
				message = 'Could not verify the uploaded ZIP. Check read access and retry.';
				const uploaded = await promisify(sftp.readFile.bind(sftp))('/' + temporary);
				if (digest(uploaded) !== digest(zip)) throw new Error(message);
				message = 'Publication failed. Check the local SFTPGo data directory.';
				if (
					!lstatSync(join(directory, 'data')).isDirectory() ||
					!lstatSync(home).isDirectory() ||
					!lstatSync(join(home, temporary)).isFile()
				)
					throw new Error(message);
				const final = '/' + filename;
				const conflict =
					'Cannot verify an identical destination. Rename or remove the file in SFTPGo before retrying.';
				message = conflict;
				const current = await promisify(sftp.lstat.bind(sftp))(final).catch((error: unknown) => {
					if ((error as { code?: number }).code !== 2) throw error;
					return undefined;
				});
				if (current) {
					if (!current.isFile() || current.size !== zip.length) throw new Error(conflict);
					const saved = await promisify(sftp.readFile.bind(sftp))(final);
					if (digest(saved) !== digest(zip)) throw new Error(conflict);
					try {
						await promisify(sftp.rename.bind(sftp))('/' + temporary, final);
					} catch (error) {
						// Without a protocol response the server may have completed the rename.
						if (typeof (error as { code?: unknown }).code !== 'number') {
							status = 'Unconfirmed';
							message = 'Delivery unconfirmed. Check the inbox before retrying.';
						}
						throw error;
					}
					return;
				}
				message = 'Publication failed. Check hard link support in the SFTPGo data directory.';
				// SFTPGo rename may overwrite a racing upload. link is atomic and fails if the name exists.
				try {
					linkSync(join(home, temporary), join(home, filename));
				} catch (error) {
					if ((error as NodeJS.ErrnoException).code === 'EEXIST') message = conflict;
					throw error;
				}
			} finally {
				try {
					unlinkSync(join(home, temporary));
				} catch {
					// Best effort, including an already renamed file or a stopped server.
				}
			}
		});
		return { status: 'Delivered', completedAt: new Date().toISOString() };
	} catch {
		return { status, error: message };
	}
}
