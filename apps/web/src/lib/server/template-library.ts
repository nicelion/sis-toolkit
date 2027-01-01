import { withDatabase } from './district-profiles';
import type { Template } from '../school-template';

export function library(save?: { name: string; template: Template }) {
	return withDatabase((db) => {
		db.exec(
			'CREATE TABLE IF NOT EXISTS school_templates (name TEXT PRIMARY KEY COLLATE NOCASE, settings TEXT NOT NULL) STRICT'
		);
		if (save) {
			const added = db
				.prepare('INSERT OR IGNORE INTO school_templates VALUES (?,?)')
				.run(save.name, JSON.stringify(save.template));
			if (!added.changes) throw Error('Choose a unique template name.');
		}
		return db.prepare('SELECT * FROM school_templates ORDER BY name').all() as {
			name: string;
			settings: string;
		}[];
	});
}
