import { admin, online, port } from '#lib/server/sftp.js';

export async function load() {
	return { online: await online(), admin, port };
}
