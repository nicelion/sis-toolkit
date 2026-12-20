import { page } from '$app/state';
import { resolve } from '$app/paths';
export function rosterQuery(params: Pick<URLSearchParams, 'get'>) {
	const query = new URLSearchParams();
	for (const key of ['revision', 'asOf', 'scope']) {
		const value = params.get(key);
		if (value) query.set(key, value);
	}
	return query;
}

type Target = {
	directory: string;
	record?: string;
	sectionId?: string;
	schoolId?: string;
	status?: string;
};

export function rosterLink(query: string, target: Target) {
	const next = new URLSearchParams(query);
	next.set('directory', target.directory);
	if (target.record) next.set('record', target.record);
	if (target.sectionId) next.set('sectionId', target.sectionId);
	if (target.schoolId && next.has('scope')) next.set('scope', target.schoolId);
	if (['sections', 'enrollments'].includes(target.directory)) {
		for (const flag of ['ended', 'upcoming'])
			if (page.url.searchParams.has(flag) || target.status?.toLowerCase() === flag)
				next.set(flag, 'on');
	}
	return resolve(`/districts/[id]?${next}`, { id: page.params.id! });
}
