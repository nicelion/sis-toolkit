export function isCalendarDate(value: string) {
	const date = new Date(`${value}T00:00:00.000Z`);
	return (
		/^\d{4}-\d{2}-\d{2}$/.test(value) &&
		Number.isFinite(date.getTime()) &&
		date.toISOString().slice(0, 10) === value
	);
}
