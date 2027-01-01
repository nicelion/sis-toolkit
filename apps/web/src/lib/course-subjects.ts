import { listScedCourses } from '@nicelion/oneroster-generator';

const subjects = new Map(listScedCourses().map(({ code, subject }) => [code.slice(0, 2), subject]));
const core = new Set(['01', '02', '03', '04']);
export const coreCourseSubjects = [...subjects]
	.filter(([code]) => core.has(code))
	.map(([, name]) => name);
export const additionalCourseSubjects = [...subjects]
	.filter(([code]) => !core.has(code))
	.map(([, name]) => name)
	.sort();
