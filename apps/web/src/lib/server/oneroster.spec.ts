import { generateFileSet } from '@nicelion/oneroster-generator';
import { createOneRoster } from '@nicelion/oneroster';
import { expect, test } from 'vitest';

test('round-trips a synthetic roster through the workspace package', () => {
	const generated = generateFileSet({
		seed: 11,
		schoolCount: 2,
		defaults: {
			counts: { students: 1, teachers: 1, admins: 0, parentsPerStudent: 0, courses: 1, classes: 1 }
		}
	});
	if (!generated.valid) throw Error(JSON.stringify(generated.diagnostics));
	const dataset = generated.data;

	const binding = createOneRoster({ version: '1.2' });
	const archive = binding.write(dataset, 'zip');
	if (!archive.valid) throw new Error(JSON.stringify(archive.diagnostics));
	const result = binding.parse(archive.data);
	if (!result.valid) throw new Error(JSON.stringify(result.diagnostics));
	expect(result.data.files).toEqual(dataset.files);
});
