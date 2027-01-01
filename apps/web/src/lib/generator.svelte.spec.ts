import { runSimulation } from '@nicelion/oneroster-generator';
import { createOneRoster } from '@nicelion/oneroster';
import { expect, test } from 'vitest';
import transfer from '../../../../packages/oneroster-generator/examples/transfer.json';

test('replays and round-trips the packaged transfer example in the browser', () => {
	const replay = runSimulation(transfer);
	if (!replay.valid) throw Error(JSON.stringify(replay.diagnostics));
	expect(replay.data.mismatches).toEqual([]);
	const binding = createOneRoster({ version: '1.2' });
	const written = binding.write(replay.data.final.roster, 'zip');
	if (!written.valid) throw Error(JSON.stringify(written.diagnostics));
	const parsed = binding.parse(written.data);
	if (!parsed.valid) throw Error(JSON.stringify(parsed.diagnostics));
	expect(parsed.diagnostics).toEqual([]);
	expect(parsed.data.files['users.csv']?.rows.map((user) => user.sourcedId)).toEqual([
		'student-1',
		'teacher-1',
		'student-2',
		'student-3',
		'teacher-2',
		'student-4'
	]);
});
