import { parse } from 'csv-parse/browser/esm/sync';
import type { Offering } from './offering-plan';

const columns = [
	'settingsId',
	'title',
	'sections',
	'grades',
	'subjects',
	'catalogId',
	'scedCode',
	'instructionalCategory',
	'options'
];
function row(fields: string[]) {
	return fields.map((field) => '"' + field.replaceAll('"', '""') + '"').join(',') + '\r\n';
}
export function offeringCsv(courses: Offering[]) {
	return (
		row(columns) +
		courses
			.map(
				({
					settingsId,
					title,
					sections,
					grades,
					subjects,
					catalogId,
					scedCode,
					instructionalCategory,
					...options
				}) =>
					row([
						String(settingsId ?? ''),
						title ?? '',
						String(sections ?? ''),
						grades?.join('|') ?? '',
						subjects?.join('|') ?? '',
						String(catalogId ?? ''),
						scedCode ?? '',
						instructionalCategory ?? '',
						JSON.stringify(options)
					])
			)
			.join('')
	);
}
export function readOfferings(text: string): Offering[] {
	let rows: string[][];
	try {
		rows = parse(text, { bom: true, skip_empty_lines: true, relax_column_count: true });
	} catch (error) {
		throw Error('Row ' + ((error as { lines?: number }).lines ?? 1) + ': Invalid CSV quoting.', {
			cause: error
		});
	}
	if (JSON.stringify(rows.shift()) !== JSON.stringify(columns) || !rows.length)
		throw Error('Row 1: Use the offerings CSV headers and include at least one offering.');
	const used = new Set<number>();
	const errors: string[] = [];
	const courses = rows.map((fields, index) => {
		const problem = (reason: string) => errors.push('Row ' + (index + 2) + ': ' + reason);
		if (fields.length !== columns.length) problem('Expected ' + columns.length + ' columns.');
		const [
			key,
			title,
			sections,
			grades,
			subjects,
			catalogId,
			scedCode,
			instructionalCategory,
			extra
		] = fields;
		for (const i of [0, 2, 5])
			if ((fields[i] || i === 0) && !/^\d+$/.test(fields[i]))
				problem('Enter a whole number for ' + columns[i] + '.');
		if (used.has(Number(key))) problem('Duplicate settingsId.');
		used.add(Number(key));
		let options: Partial<Offering> = {};
		try {
			options = JSON.parse(extra || '{}') as Partial<Offering>;
			if (
				!options ||
				typeof options !== 'object' ||
				Array.isArray(options) ||
				columns.some((k) => Object.hasOwn(options, k))
			)
				throw Error();
		} catch {
			problem('Use a JSON object for additional options.');
		}
		return {
			...options,
			settingsId: Number(key),
			title: title || undefined,
			sections: sections ? Number(sections) : undefined,
			grades: grades ? grades.split('|') : undefined,
			subjects: subjects ? subjects.split('|') : undefined,
			catalogId: catalogId ? Number(catalogId) : undefined,
			scedCode: scedCode || undefined,
			instructionalCategory: instructionalCategory || undefined
		};
	});
	if (errors.length) throw Error(errors.join('\n'));
	return courses;
}
