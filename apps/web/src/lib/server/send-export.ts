import { createHash, randomUUID } from 'node:crypto';
import { link, lstat } from 'node:fs/promises';
import { join, basename } from 'node:path';
import { promisify } from 'node:util';
import { districtCredentials, provisionDistrict } from './district-accounts';
import { directory, withSftp } from './sftp';

function digest(bytes: Uint8Array) {
	return createHash('sha256').update(bytes).digest('hex');
}

import { withDatabase } from './district-profiles';

export type DeliveryAttempt = {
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
					`SELECT export_id AS exportId, filename, started_at AS startedAt,
 completed_at AS completedAt,status,error FROM delivery_attempts
 WHERE district_id=? AND (? IS NULL OR export_id=?) ORDER BY id DESC`
				)
				.all(id, exportId ?? null, exportId ?? null) as DeliveryAttempt[]
	);
}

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
	const result = await publish(id, archive);
	withDatabase((db) =>
		db
			.prepare('UPDATE delivery_attempts SET status=?,completed_at=?,error=? WHERE id=?')
			.run(
				result.error ? 'Failed' : 'Delivered',
				result.completedAt ?? new Date().toISOString(),
				result.error ?? null,
				attempt
			)
	);
	return result;
}

async function publish(id: string, { filename, zip }: { filename: string; zip: Uint8Array }) {
	let message = 'Check the district account and run pnpm sftp:up before retrying.';
	try {
		if (
			filename !== basename(filename) ||
			!filename.endsWith('.zip') ||
			!(await provisionDistrict(id))
		)
			return { error: message };
		const credentials = districtCredentials(id);
		message = 'Check the SFTP host key and district login before retrying.';
		await withSftp(credentials, async (sftp) => {
			const temporary = randomUUID() + '.part';
			const home = join(directory, 'data', credentials.username);
			message = 'SFTP upload failed. Check inbox permissions and available space.';
			const handle = await promisify(sftp.open.bind(sftp))('/' + temporary, 'wx');
			try {
				try {
					await promisify(sftp.write.bind(sftp))(handle, Buffer.from(zip), 0, zip.length, 0);
				} finally {
					await promisify(sftp.close.bind(sftp))(handle);
				}
				message = 'Could not verify the uploaded ZIP. Check read access and retry.';
				const uploaded = await promisify(sftp.readFile.bind(sftp))('/' + temporary);
				if (digest(uploaded) !== digest(zip)) throw new Error(message);
				message = 'Publication failed. Check the local SFTPGo data directory.';
				if (
					!(await lstat(join(directory, 'data'))).isDirectory() ||
					!(await lstat(home)).isDirectory() ||
					!(await lstat(join(home, temporary))).isFile()
				)
					throw new Error(message);
				// SFTPGo rename may overwrite a racing upload. link is atomic and fails if the name exists.
				try {
					await link(join(home, temporary), join(home, filename));
				} catch (error) {
					if ((error as NodeJS.ErrnoException).code === 'EEXIST')
						message = 'A file already exists. Rename or remove it in SFTPGo before retrying.';
					throw error;
				}
			} finally {
				await promisify(sftp.unlink.bind(sftp))('/' + temporary).catch(() => {});
			}
		});
		return { completedAt: new Date().toISOString() };
	} catch {
		return { error: message };
	}
}
