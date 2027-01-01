import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseRoster } from '../../../tests/parse-roster';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { ClassPlacement } from '#lib/class-placement.js';
import { defaultCalendar, type DistrictProfile } from '#lib/district-profile.js';
import { createDistrictProfile, listDistrictProfiles } from './district-profiles';
import { generateDistrictBaseline } from './district-roster';
import { getExportZip, saveBaseline, saveBulkExport } from './roster-exports';
import { previewRosterScenario, saveRosterScenario } from './roster-scenarios';
import { getRosterSnapshot } from './roster-snapshots';

let directory: string;
const modifiedAt = '2027-07-20T12:00:00.000Z';
const effectiveDate = '2027-08-01';
const newYear = {
	kind: 'create-school-year',
	title: '2027–2028',
	startDate: '2027-08-01',
	endDate: '2028-07-01',
	terms: [
		{ title: 'Autumn', startDate: '2027-08-01', endDate: '2027-12-20' },
		{ title: 'Spring', startDate: '2028-01-05', endDate: '2028-06-15' }
	]
} as const;

beforeEach(() => {
	directory = mkdtempSync(join(tmpdir(), 'oneroster-school-year-'));
	vi.stubEnv('ONEROSTER_WEB_DB', join(directory, 'districts.sqlite'));
});

afterEach(() => {
	vi.unstubAllEnvs();
	rmSync(directory, { recursive: true, force: true });
});

function createBaseline() {
	const counts = {
		studentsPerSchool: 2,
		teachersPerSchool: 1,
		adminsPerSchool: 0,
		parentsPerStudent: 0,
		coursesPerSchool: 1,
		classesPerSchool: 1
	};
	const profile: DistrictProfile = {
		name: 'Cedar District',
		seed: 314,
		sourcedId: 'cedar',
		schools: [
			{ name: 'North Cedar', sourcedId: 'cedar-north', counts },
			{ name: 'South Cedar', sourcedId: 'cedar-south', counts }
		],
		calendar: defaultCalendar,
		idPrefixes: {},
		emailTemplates: {}
	};
	createDistrictProfile(profile);
	const [{ id }] = listDistrictProfiles();
	saveBaseline(id, generateDistrictBaseline(profile));
	return { id, baseline: getRosterSnapshot(id)! };
}

function exportRoster(id: string, revision: number) {
	const exportId = saveBulkExport(id, undefined, revision);
	const { zip } = getExportZip(id, exportId)!;
	return parseRoster(zip);
}

test('adds a school year and its terms without touching users, grades, or class assignments', () => {
	const { id, baseline } = createBaseline();
	const before = exportRoster(id, 1);
	const preview = previewRosterScenario(id, { effectiveDate, operations: [newYear] }, modifiedAt);
	const year = preview.changes.find(
		(change) => change.file === 'academicSessions' && change.after?.type === 'schoolYear'
	);
	expect(year?.after).not.toHaveProperty('parentSourcedId');
	expect(year).toMatchObject({
		after: {
			title: '2027–2028',
			startDate: '2027-08-01',
			endDate: '2028-07-01',
			schoolYear: '2028'
		}
	});
	expect(preview.changes).toHaveLength(3);
	for (const title of ['Autumn', 'Spring']) {
		expect(
			preview.changes.find(
				(change) => change.file === 'academicSessions' && change.after?.title === title
			)
		).toMatchObject({
			file: 'academicSessions',
			after: { type: 'term', schoolYear: '2028', parentSourcedId: year!.sourcedId }
		});
	}
	expect(preview.changes.every((change) => !change.before)).toBe(true);

	const revision = saveRosterScenario(id, preview.token);
	expect(getRosterSnapshot(id)?.revision).toBe(2);
	expect(getRosterSnapshot(id, 1)).toEqual(baseline);
	expect(exportRoster(id, revision)).toEqual({
		...before,
		academicSessions: [...before.academicSessions, ...preview.changes.map(({ after }) => after)]
	});
});

test('copies the previous schedule into the selected saved term without copying enrollments', () => {
	const { id, baseline } = createBaseline();
	const create = previewRosterScenario(id, { effectiveDate, operations: [newYear] }, modifiedAt);
	const revision = saveRosterScenario(id, create.token);
	const calendarOnly = exportRoster(id, revision);
	const oldYear = baseline.dataset.academicSessions.find((row) => row.type === 'schoolYear')!;
	const oldTerm = baseline.dataset.academicSessions.find((row) => row.type === 'term')!;
	const savedYear = calendarOnly.academicSessions.find((row) => row.title === '2027–2028')!;
	const spring = calendarOnly.academicSessions.find((row) => row.title === 'Spring')!;
	const operations = [
		{
			kind: 'copy-class-schedule',
			sourceYearId: oldYear.sourcedId,
			destination: {
				kind: 'saved',
				yearId: savedYear.sourcedId,
				termMappings: [{ sourceTermId: oldTerm.sourcedId, destinationTerms: [spring.sourcedId] }]
			}
		}
	] as const;
	const preview = previewRosterScenario(id, { effectiveDate, operations }, modifiedAt);
	expect(preview.generatorScenario?.operations).toEqual(operations);
	const newCourses = preview.changes.filter((change) => change.file === 'courses');
	const newClasses = preview.changes.filter((change) => change.file === 'classes');
	expect(preview.changes).toHaveLength(4);
	expect(newCourses).toHaveLength(2);
	expect(newClasses).toHaveLength(2);
	for (const oldCourse of calendarOnly.courses) {
		const copied = newCourses.find(
			(change) => change.after?.orgSourcedId === oldCourse.orgSourcedId
		);
		expect(copied?.after).toEqual({
			...oldCourse,
			sourcedId: copied?.sourcedId,
			schoolYearSourcedId: savedYear.sourcedId
		});
		expect(calendarOnly.courses.some((row) => row.sourcedId === copied?.sourcedId)).toBe(false);
		const oldClass = calendarOnly.classes.find(
			(row) => row.courseSourcedId === oldCourse.sourcedId
		);
		const copiedClass = newClasses.find(
			(change) => change.after?.courseSourcedId === copied?.sourcedId
		);
		expect(copiedClass?.after).toEqual({
			...oldClass,
			sourcedId: copiedClass?.sourcedId,
			courseSourcedId: copied?.sourcedId,
			termSourcedIds: [spring.sourcedId]
		});
		expect(calendarOnly.classes.some((row) => row.sourcedId === copiedClass?.sourcedId)).toBe(
			false
		);
	}

	const result = exportRoster(id, saveRosterScenario(id, preview.token));
	expect(result).toEqual({
		...calendarOnly,
		courses: [...calendarOnly.courses, ...newCourses.map(({ after }) => after)],
		classes: [...calendarOnly.classes, ...newClasses.map(({ after }) => after)]
	});
});

test('can target terms created in the same preview even when schedule copy is listed first', () => {
	const { id, baseline } = createBaseline();
	const oldYear = baseline.dataset.academicSessions.find((row) => row.type === 'schoolYear')!;
	const oldTerm = baseline.dataset.academicSessions.find((row) => row.type === 'term')!;
	const preview = previewRosterScenario(
		id,
		{
			effectiveDate,
			operations: [
				{
					kind: 'copy-class-schedule',
					sourceYearId: oldYear.sourcedId,
					destination: {
						kind: 'created',
						termMappings: [{ sourceTermId: oldTerm.sourcedId, destinationTerms: [0, 1] }]
					}
				},
				newYear
			]
		},
		modifiedAt
	);
	const destinationTerms = preview.changes
		.filter((row) => row.file === 'academicSessions' && row.after?.type === 'term')
		.map(({ sourcedId }) => sourcedId);
	expect(destinationTerms).toHaveLength(2);
	const classes = preview.changes.filter((row) => row.file === 'classes');
	expect(classes).toHaveLength(2);
	expect(classes.map(({ after }) => after!.termSourcedIds)).toEqual([
		destinationTerms,
		destinationTerms
	]);

	const revision = saveRosterScenario(id, preview.token);
	expect(revision).toBe(2);
	const saved = getRosterSnapshot(id, revision)!;
	expect(saved.snapshot).toEqual(preview.snapshot);
	expect(saved.generatorScenario?.operations.map((op) => op.kind)).toEqual([
		'create-school-year',
		'copy-class-schedule'
	]);
	expect(saved.resolvedOperations?.[1]).toMatchObject({
		destination: {
			kind: 'saved',
			termMappings: [{ sourceTermId: oldTerm.sourcedId, destinationTerms }]
		}
	});
	const parsed = exportRoster(id, revision);
	expect(parsed.classes.filter((row) => row.sourcedId === classes[0].sourcedId)).toEqual([
		classes[0].after
	]);
	expect(parsed.enrollments).toEqual(exportRoster(id, 1).enrollments);
});

test('places returning students and teachers in a copied class without replacing historical assignments', () => {
	const { id, baseline } = createBaseline();
	const oldYear = baseline.dataset.academicSessions.find((row) => row.type === 'schoolYear')!;
	const oldTerm = baseline.dataset.academicSessions.find((row) => row.type === 'term')!;
	const calendar = previewRosterScenario(
		id,
		{
			effectiveDate,
			operations: [
				newYear,
				{
					kind: 'copy-class-schedule',
					sourceYearId: oldYear.sourcedId,
					destination: {
						kind: 'created',
						termMappings: [{ sourceTermId: oldTerm.sourcedId, destinationTerms: [0] }]
					}
				}
			]
		},
		modifiedAt
	);
	const scheduleRevision = saveRosterScenario(id, calendar.token);
	const before = exportRoster(id, scheduleRevision);
	const section = calendar.changes.find(
		(row) => row.file === 'classes' && row.after?.schoolSourcedId === 'cedar-north'
	)!;
	const operations = ['student-1', 'teacher-1'].map((userId) => ({
		kind: 'class-placement' as const,
		userId,
		schoolId: 'cedar-north',
		role: userId === 'student-1' ? ('student' as const) : ('teacher' as const),
		classIds: [section.sourcedId]
	}));
	const preview = previewRosterScenario(id, { effectiveDate, operations }, modifiedAt);
	const assignments = [
		{
			userSourcedId: 'student-1',
			role: 'student',
			classSourcedId: section.sourcedId,
			schoolSourcedId: 'cedar-north',
			beginDate: '2027-08-01',
			endDate: '2027-12-20'
		},
		{
			userSourcedId: 'teacher-1',
			role: 'teacher',
			classSourcedId: section.sourcedId,
			schoolSourcedId: 'cedar-north',
			beginDate: '2027-08-01',
			endDate: '2027-12-20',
			primary: false
		}
	];
	expect(preview.changes).toMatchObject(
		assignments.map((after) => ({ file: 'enrollments', after }))
	);
	expect(preview.changes.every(({ before }) => before === undefined)).toBe(true);
	const student = preview.changes[0];
	expect(student.file === 'enrollments' && student.after?.primary).toBeUndefined();

	const revision = saveRosterScenario(id, preview.token);
	const after = exportRoster(id, revision);
	expect(after.users).toEqual(before.users);
	expect(after.roles).toEqual(before.roles);
	expect(after.academicSessions).toEqual(before.academicSessions);
	expect(after.classes).toEqual(before.classes);
	expect(after.enrollments.slice(0, before.enrollments.length)).toEqual(before.enrollments);
	expect(after.enrollments.slice(before.enrollments.length)).toMatchObject(assignments);
	expect(getRosterSnapshot(id, 1)).toEqual(baseline);
});

test('rejects class placements outside the selected school, role, or term', () => {
	const { id, baseline } = createBaseline();
	const northClass = baseline.dataset.classes.find((row) => row.schoolSourcedId === 'cedar-north')!;
	const southClass = baseline.dataset.classes.find((row) => row.schoolSourcedId === 'cedar-south')!;
	const placement = {
		kind: 'class-placement',
		userId: 'student-1',
		schoolId: 'cedar-north',
		role: 'student',
		classIds: [northClass.sourcedId]
	} as const;

	function preview(operation: ClassPlacement, date: string) {
		return previewRosterScenario(id, { effectiveDate: date, operations: [operation] }, modifiedAt);
	}
	expect(() => preview({ ...placement, schoolId: 'cedar-south' }, effectiveDate)).toThrow(
		'matching active role'
	);
	expect(() => preview({ ...placement, role: 'teacher' }, effectiveDate)).toThrow(
		'matching active role'
	);
	expect(() => preview({ ...placement, classIds: [southClass.sourcedId] }, effectiveDate)).toThrow(
		'destination class at the selected school'
	);
	expect(() => preview(placement, effectiveDate)).toThrow('no term on the Effective date');
	expect(() => preview(placement, '2026-10-15')).toThrow('overlapping enrollment');
	expect(getRosterSnapshot(id)).toEqual(baseline);
});
