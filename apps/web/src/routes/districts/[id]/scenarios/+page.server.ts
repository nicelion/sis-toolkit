import { familyReport } from '@nicelion/oneroster-generator';
import { createHash } from 'node:crypto';
import { error, fail, redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import type { RosterOperation } from '#lib/roster-scenario.js';
import { isStaffRole } from '#lib/staff-role.js';
import {
	readStudentMovementFields,
	studentMovementOperations
} from '#lib/student-movement-fields.js';
import { gradeStudents } from '#lib/server/apply-grade-progression.js';
import { rosterRecordChanges } from '#lib/server/apply-roster-scenario.js';
import {
	classPlacementOperation,
	readClassPlacementFields
} from '#lib/server/class-placement-form.js';
import { departureOperation, readDepartureFields } from '#lib/server/departure-form.js';
import { getDistrictProfile } from '#lib/server/district-profiles.js';
import { RosterInputError } from '#lib/server/district-roster.js';
import { arrivalOperation, readArrivalFields } from '#lib/server/roster-arrival-form.js';
import { saveBulkExport } from '#lib/server/roster-exports.js';
import { previewRosterScenario, saveRosterScenario } from '#lib/server/roster-scenarios.js';
import { getRosterSnapshot, listRosterRevisions } from '#lib/server/roster-snapshots.js';
import {
	readSchoolYearFields,
	schoolYearOperations,
	schoolYearOptions
} from '#lib/server/school-year-scenario-form.js';
import {
	readStaffRoleChangeFields,
	staffRoleChangeOperation
} from '#lib/server/staff-role-change-form.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ params, url }) => {
	const district = getDistrictProfile(params.id);
	if (!district) error(404, 'District profile not found.');

	const revisions = listRosterRevisions(params.id);
	const latest = revisions[0];
	const requested = url.searchParams.get('revision');
	const selected =
		requested === null ? latest : revisions.find(({ revision }) => String(revision) === requested);
	if (requested !== null && !selected) error(404, 'Roster revision not found.');

	const snapshot = selected && getRosterSnapshot(params.id, selected.revision);
	const source =
		snapshot?.scenario && getRosterSnapshot(params.id, snapshot.scenario.sourceRevision);
	return {
		id: params.id,
		districtName: district.name,
		familyReport: snapshot && familyReport(snapshot.snapshot),
		historicalSettingsUnknown: snapshot?.historicalSettingsUnknown,
		revisions,
		latest,
		selected,
		schoolsConfig: snapshot?.snapshot.settings.schools.map(({ sourcedId, grades, counts }) => ({
			sourcedId,
			grades,
			parentsPerStudent: counts.parentsPerStudent
		})),
		gradeStudents: snapshot ? gradeStudents(snapshot.dataset) : [],
		assignmentRoster: snapshot
			? {
					academicSessions: snapshot.dataset.academicSessions,
					classes: snapshot.dataset.classes,
					enrollments: snapshot.dataset.enrollments,
					roles: snapshot.dataset.roles.filter(
						({ role }) => role === 'student' || isStaffRole(role)
					),
					orgs: snapshot.dataset.orgs
				}
			: undefined,
		departureScopes: {
			orgs:
				snapshot?.dataset.orgs.map(({ sourcedId, type, name }) => ({ sourcedId, type, name })) ??
				[],
			grades: [
				...new Set([
					...(snapshot?.dataset.users.flatMap(({ grades }) => grades) ?? []),
					...(snapshot?.dataset.courses.flatMap(({ grades }) => grades ?? []) ?? [])
				])
			].sort()
		},
		savedChanges: source && snapshot ? rosterRecordChanges(source.dataset, snapshot.dataset) : [],
		schoolYears: snapshot ? schoolYearOptions(snapshot.dataset) : [],
		users:
			snapshot?.dataset.users.map(({ sourcedId, givenName, familyName, enabledUser }) => ({
				sourcedId,
				givenName,
				familyName,
				enabledUser
			})) ?? []
	};
};

function scheduleKey(revision: number, operations: readonly RosterOperation[]) {
	return createHash('sha256')
		.update(JSON.stringify([revision, operations]))
		.digest('base64url');
}

function copiedOptions(
	preview: ReturnType<typeof previewRosterScenario>,
	schedule: readonly RosterOperation[]
) {
	const classes = preview.changes.flatMap((change) =>
		change.file === 'classes' && !change.before && change.after ? [change.after] : []
	);
	if (!classes.length) return;
	return {
		key: scheduleKey(preview.sourceRevision, schedule),
		classes,
		academicSessions: preview.changes.flatMap((change) =>
			change.file === 'academicSessions' && !change.before && change.after ? [change.after] : []
		)
	};
}

export const actions: Actions = {
	preview: async ({ params, request }) => {
		if (!getDistrictProfile(params.id)) error(404, 'District profile not found.');
		const fields = await request.formData();
		const read = (name: string) => {
			const value = fields.get(name);
			return typeof value === 'string' ? value : '';
		};
		const readUserIds = (name: string) => [
			...new Set(fields.getAll(name + '.userId').filter((value) => typeof value === 'string'))
		];
		const readGradeSelections = (name: string) => ({
			selected: read(name) === 'on',
			userIds: readUserIds(name)
		});
		const values = {
			effectiveDate: read('effectiveDate'),
			generationSettings: read('generationSettings').trim(),
			studentMovements: readStudentMovementFields(fields),
			placements: readClassPlacementFields(fields, read),
			access: fields.get('access') === 'on',
			schoolYear: readSchoolYearFields(fields),
			accessUserIds: readUserIds('access').filter(Boolean),
			enabledUser: read('access.enabledUser'),
			studentArrival: readArrivalFields(fields, 'student'),
			staffArrival: readArrivalFields(fields, 'staff'),
			studentDeparture: readDepartureFields(read, 'student'),
			staffDeparture: readDepartureFields(read, 'staff'),
			staffRoleChange: readStaffRoleChangeFields(fields, read),
			advanceGrade: readGradeSelections('advanceGrade'),
			graduation: readGradeSelections('graduation')
		};

		try {
			const schedule = schoolYearOperations(values.schoolYear);
			const modifiedAt = new Date().toISOString();
			if (read('review') === 'schedule') {
				const preview = previewRosterScenario(
					params.id,
					{ effectiveDate: values.effectiveDate, operations: schedule },
					modifiedAt
				);
				return { values, copiedOptions: copiedOptions(preview, schedule) };
			}

			if (read('scheduleKey')) {
				const source = getRosterSnapshot(params.id);
				if (!source || scheduleKey(source.revision, schedule) !== read('scheduleKey')) {
					throw new RosterInputError(
						'The schedule or roster revision changed. Preview the copied classes again.'
					);
				}
			}
			const operations: RosterOperation[] = [...schedule];
			if (values.generationSettings) {
				let settings: unknown;
				try {
					settings = JSON.parse(values.generationSettings);
				} catch {
					throw new RosterInputError('Enter valid JSON for generation settings.');
				}
				if (!settings || typeof settings !== 'object' || Array.isArray(settings)) {
					throw new RosterInputError('Enter generation settings as a JSON object.');
				}
				operations.push({ kind: 'settings', settings });
			}
			if (values.access) {
				const { accessUserIds, enabledUser } = values;
				if (!accessUserIds.length) {
					throw new RosterInputError('Select at least one user for the access-only change.');
				}
				if (enabledUser !== 'true' && enabledUser !== 'false') {
					throw new RosterInputError('Choose whether to enable or disable access.');
				}
				operations.push({ kind: 'access', users: { ids: accessUserIds }, enabledUser });
			}
			operations.push(...studentMovementOperations(values.studentMovements));
			operations.push(...values.placements.map(classPlacementOperation));
			if (values.studentArrival.selected) {
				operations.push(arrivalOperation('student', values.studentArrival));
			}
			if (values.staffArrival.selected) {
				operations.push(arrivalOperation('staff', values.staffArrival));
			}
			if (values.studentDeparture.selected) {
				operations.push(departureOperation('student', values.studentDeparture));
			}
			if (values.staffDeparture.selected) {
				operations.push(departureOperation('staff', values.staffDeparture));
			}
			if (values.staffRoleChange.selected)
				operations.push(staffRoleChangeOperation(values.staffRoleChange));
			if (values.advanceGrade.selected) {
				operations.push({ kind: 'advance-grade', userIds: values.advanceGrade.userIds });
			}
			if (values.graduation.selected) {
				operations.push({ kind: 'graduation', userIds: values.graduation.userIds });
			}
			const preview = previewRosterScenario(
				params.id,
				{ effectiveDate: values.effectiveDate, operations },
				modifiedAt
			);
			return { values, preview, copiedOptions: copiedOptions(preview, schedule) };
		} catch (cause) {
			if (cause instanceof RosterInputError) return fail(400, { values, error: cause.message });
			throw cause;
		}
	},
	save: async ({ params, request }) => {
		if (!getDistrictProfile(params.id)) error(404, 'District profile not found.');
		const token = (await request.formData()).get('token');
		let revision: number;
		try {
			revision = saveRosterScenario(params.id, typeof token === 'string' ? token : '');
		} catch (cause) {
			if (cause instanceof RosterInputError) return fail(409, { error: cause.message });
			throw cause;
		}
		redirect(303, resolve(`/districts/[id]/scenarios?revision=${revision}`, params));
	},
	export: async ({ params, request }) => {
		if (!getDistrictProfile(params.id)) error(404, 'District profile not found.');
		const revision = Number((await request.formData()).get('revision'));
		if (!Number.isSafeInteger(revision) || revision < 1) {
			return fail(400, { error: 'Choose a saved roster revision to export.' });
		}

		let exportId: string;
		try {
			exportId = saveBulkExport(params.id, undefined, revision);
		} catch (cause) {
			if (cause instanceof RosterInputError) return fail(400, { error: cause.message });
			throw cause;
		}
		redirect(303, resolve('/districts/[id]/exports/[exportId]', { id: params.id, exportId }));
	}
};
