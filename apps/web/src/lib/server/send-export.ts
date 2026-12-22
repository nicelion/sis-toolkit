import { createHash, randomUUID } from 'node:crypto';
import { link, lstat } from 'node:fs/promises';
import { join, basename } from 'node:path';
import { promisify } from 'node:util';
import { districtCredentials, provisionDistrict } from './district-accounts';
import { directory, withSftp } from './sftp';

function digest(bytes: Uint8Array) {
	return createHash('sha256').update(bytes).digest('hex');
}

export async function sendExport(
	id: string,
	{ filename, zip }: { filename: string; zip: Uint8Array }
) {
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
