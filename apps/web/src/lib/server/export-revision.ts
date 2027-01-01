export function parseExportRevision(value: FormDataEntryValue | null) {
	if (typeof value !== 'string') return;
	const revision = Number(value);
	if (Number.isSafeInteger(revision) && revision >= 1) return revision;
}
