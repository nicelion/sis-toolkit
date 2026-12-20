export function rosterQuery(params: Pick<URLSearchParams, 'get'>) {
	const query = new URLSearchParams();
	for (const key of ['revision', 'asOf', 'scope']) {
		const value = params.get(key);
		if (value) query.set(key, value);
	}
	return query;
}
