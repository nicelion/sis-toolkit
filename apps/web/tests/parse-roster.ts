import { createOneRoster } from '@nicelion/oneroster';
import { rosterRows } from '../src/lib/roster';

export function parseRoster(zip: Uint8Array) {
	const parsed = createOneRoster({ version: '1.2' }).parse(zip);
	if (!parsed.valid) throw new Error(JSON.stringify(parsed.diagnostics));
	return rosterRows(parsed.data);
}
