import { randomUUID } from 'node:crypto';
import { withDatabase } from '#lib/server/district-profiles.js';

export function listCatalogCourses() {
	return withDatabase((database) => {
		const rows = database
			.prepare('SELECT id, title, subjects FROM course_catalog ORDER BY title COLLATE NOCASE, id')
			.all() as { id: string; title: string; subjects: string }[];
		return rows.map((row) => ({ ...row, subjects: JSON.parse(row.subjects) as string[] }));
	});
}

export function addCatalogCourse(title: string, subjects: string[]): string {
	const id = randomUUID();
	withDatabase((database) => {
		database
			.prepare('INSERT INTO course_catalog (id, title, subjects) VALUES (?, ?, ?)')
			.run(id, title, JSON.stringify(subjects));
	});
	return id;
}

export function updateCatalogCourse(id: string, title: string, subjects: string[]): boolean {
	return withDatabase((database) => {
		const result = database
			.prepare('UPDATE course_catalog SET title = ?, subjects = ? WHERE id = ?')
			.run(title, JSON.stringify(subjects), id);
		return result.changes > 0;
	});
}

export function deleteCatalogCourse(id: string): boolean {
	return withDatabase((database) => {
		const result = database.prepare('DELETE FROM course_catalog WHERE id = ?').run(id);
		return result.changes > 0;
	});
}
