import type { Condition } from './conditions';
export type DirectoryRow = {
	id: string;
	schools: string[];
	filters?: Record<string, string[]>;
	search?: string[];
	links?: Record<string, { directory: string; record?: string; sectionId?: string }>;
	values: Record<string, string>;
};

export function countRows(key: string, label: string, rows: DirectoryRow[]) {
	const counts = new Map<string, number>();
	for (const row of rows)
		for (const school of new Set(row.schools)) counts.set(school, (counts.get(school) ?? 0) + 1);
	return { key, label, total: rows.length, schools: Object.fromEntries(counts) };
}

export function browseDirectory(
	rows: DirectoryRow[],
	query: URLSearchParams,
	scope?: string,
	pagination: 'page' | 'all' = 'page',
	conditions: Condition[] = [],
	termLabels = new Map<string, string>()
) {
	const scoped = rows.filter((row) => !scope || row.schools.includes(scope));
	const school = scope ? null : query.get('school');
	const q = query.get('q')?.trim().toLowerCase() ?? '';
	const filters = Array.from(
		new Set(scoped.flatMap((row) => Object.keys(row.filters ?? {}))),
		(key) => ({
			key,
			options: [...new Set(scoped.flatMap((row) => row.filters?.[key] ?? []))]
				.sort()
				.map((value) => ({
					value,
					label: key === 'term' ? (termLabels.get(value) ?? value) : value
				})),
			selected: query.get(key)
		})
	);
	const selected = query.get('condition');
	const condition = conditions.find((item) => item.key === selected);

	const matches = scoped.filter(
		(row) =>
			(!selected || condition?.ids.has(row.id)) &&
			(!query.has('sectionId') || row.links?.Section?.record === query.get('sectionId')) &&
			(!school || row.schools.includes(school)) &&
			filters.every(({ key, selected }) => !selected || row.filters?.[key]?.includes(selected)) &&
			(!q ||
				[row.id, ...(row.search ?? Object.values(row.values))].some((value) =>
					value.toLowerCase().includes(q)
				))
	);
	if (conditions.length || selected)
		filters.push({
			key: 'condition',
			options: conditions.map((item) => ({ value: item.key, label: item.label })),
			selected
		});
	for (const { selected, options } of filters) {
		if (selected && !options.some((option) => option.value === selected))
			options.push({ value: selected, label: selected + ' (unavailable)' });
	}
	const columns = Object.keys(scoped[0]?.values ?? {}).filter(
		(key) => key !== 'sourcedId' || query.has('technical')
	);
	const sort = columns.find((column) => column === query.get('sort')) ?? columns[0];
	const descending = query.get('order') === 'desc';
	const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
	matches.sort(
		(a, b) =>
			(descending ? -1 : 1) * collator.compare(a.values[sort], b.values[sort]) ||
			a.id.localeCompare(b.id)
	);
	const size = pagination === 'all' ? Math.max(1, matches.length) : 10;
	const pages = Math.ceil(matches.length / size);
	const page = Math.max(1, Math.min(pages, Math.floor(Number(query.get('page'))) || 1));
	return {
		rows: matches.slice((page - 1) * size, page * size),
		total: matches.length,
		empty: !scoped.length,
		filters,
		columns,
		sort,
		descending,
		page,
		pages
	};
}

export function directoryCsv({ columns, rows }: ReturnType<typeof browseDirectory>) {
	function cell(value: string) {
		// Spreadsheet readers can evaluate formulas even inside quoted CSV fields.
		const text = /^([\t\r\n]|\s*[=+@\-＝＋＠－])/.test(value) ? "'" + value : value;
		return '"' + text.replaceAll('"', '""') + '"';
	}
	const records = rows.map(({ values, id }) =>
		columns.map((key, index) => cell(values[key] || (index === 0 ? id : ''))).join(',')
	);
	return [columns.map(cell).join(','), ...records, ''].join('\r\n');
}
