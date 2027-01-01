import { rosterRows } from '#lib/roster.js';
import { applyScenario, type Scenario } from '@nicelion/oneroster-generator';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseRoster } from '../../../tests/parse-roster';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { defaultCalendar, type DistrictProfile } from '#lib/district-profile.js';
import { createDistrictProfile, listDistrictProfiles } from './district-profiles';
import { generateDistrictBaseline, savedBaseline } from './district-roster';
import { getExportZip, saveBaseline, saveBulkExport } from './roster-exports';
import { previewRosterScenario, saveRosterScenario } from './roster-scenarios';
import { getRosterSnapshot, listRosterRevisions } from './roster-snapshots';

let directory: string;
const effectiveDate = '2026-10-15';
const modifiedAt = '2026-12-01T18:30:00.000Z';
const sourceSchoolId = 'cedar-north';
const destinationSchoolId = 'cedar-south';

beforeEach(() => {
	directory = mkdtempSync(join(tmpdir(), 'oneroster-combined-scenario-'));
	vi.stubEnv('ONEROSTER_WEB_DB', join(directory, 'districts.sqlite'));
});

afterEach(() => {
	vi.unstubAllEnvs();
	rmSync(directory, { recursive: true, force: true });
});

function createBaseline(openSectionFor?: string) {
	const counts = {
		studentsPerSchool: 5,
		teachersPerSchool: 1,
		adminsPerSchool: 0,
		parentsPerStudent: 0,
		coursesPerSchool: 1,
		classesPerSchool: openSectionFor ? 2 : 1
	};
	const profile: DistrictProfile = {
		name: 'Cedar District',
		seed: 314,
		sourcedId: 'cedar',
		schools: [
			{ name: 'North Cedar', sourcedId: sourceSchoolId, counts },
			{ name: 'South Cedar', sourcedId: destinationSchoolId, counts }
		],
		calendar: defaultCalendar,
		idPrefixes: {},
		emailTemplates: {}
	};
	createDistrictProfile(profile);
	const [{ id }] = listDistrictProfiles();
	const baseline = rosterRows(structuredClone(generateDistrictBaseline(profile).roster));
	if (openSectionFor) {
		const [, openSection] = baseline.classes.filter(
			({ schoolSourcedId }) => schoolSourcedId === sourceSchoolId
		);
		baseline.enrollments = baseline.enrollments.filter(
			({ userSourcedId, classSourcedId }) =>
				userSourcedId !== openSectionFor || classSourcedId !== openSection.sourcedId
		);
	}
	saveBaseline(id, savedBaseline(profile, baseline));
	return { id, baseline: getRosterSnapshot(id, 1)!.dataset };
}

function saveAndExport(id: string, preview: ReturnType<typeof previewRosterScenario>) {
	expect(listRosterRevisions(id)).toEqual([{ revision: 1 }]);
	const revision = saveRosterScenario(id, preview.token);
	expect(revision).toBe(2);
	expect(listRosterRevisions(id).map((entry) => entry.revision)).toEqual([2, 1]);
	const saved = getRosterSnapshot(id, revision)!;
	expect(saved.scenario).toEqual({
		sourceRevision: 1,
		effectiveDate: preview.effectiveDate,
		modifiedAt,
		operations: preview.operations
	});
	const exportId = saveBulkExport(id, undefined, revision);
	const { zip } = getExportZip(id, exportId)!;
	const parsed = parseRoster(zip);
	for (const { file, sourcedId, after } of preview.changes) {
		expect(saved.dataset[file].find((row) => row.sourcedId === sourcedId)).toEqual(after);
	}
	return parsed;
}

test('saves calendar creation, schedule copying, and grade advancement as one rollover revision', () => {
	const { id, baseline } = createBaseline();
	const oldYear = baseline.academicSessions.find(({ type }) => type === 'schoolYear')!;
	const oldTerm = baseline.academicSessions.find(({ type }) => type === 'term')!;
	const rolloverDate = '2027-08-01';
	const operations = [
		{
			kind: 'create-school-year',
			title: '2027–2028',
			startDate: rolloverDate,
			endDate: '2028-07-01',
			terms: [{ title: 'Fall 2027', startDate: rolloverDate, endDate: '2027-12-20' }]
		},
		{
			kind: 'copy-class-schedule',
			sourceYearId: oldYear.sourcedId,
			destination: {
				kind: 'created',
				termMappings: [{ sourceTermId: oldTerm.sourcedId, destinationTerms: [0] }]
			}
		},
		{ kind: 'advance-grade', userIds: ['student-1', 'student-6'] }
	] as const;
	const preview = previewRosterScenario(
		id,
		{ effectiveDate: rolloverDate, operations },
		modifiedAt
	);
	expect(preview.changes.filter(({ file }) => file === 'users')).toMatchObject([
		{ sourcedId: 'student-1', before: { grades: ['09'] }, after: { grades: ['10'] } },
		{ sourcedId: 'student-6', before: { grades: ['09'] }, after: { grades: ['10'] } }
	]);
	const year = preview.changes.find(
		(change) => change.file === 'academicSessions' && change.after?.type === 'schoolYear'
	)!;
	const term = preview.changes.find(
		(change) => change.file === 'academicSessions' && change.after?.type === 'term'
	)!;
	expect(term.after).toMatchObject({ parentSourcedId: year.sourcedId, startDate: rolloverDate });

	const exported = saveAndExport(id, preview);
	expect(
		exported.users.filter(({ sourcedId }) => sourcedId === 'student-1' || sourcedId === 'student-6')
	).toMatchObject([
		{ sourcedId: 'student-1', grades: ['10'] },
		{ sourcedId: 'student-6', grades: ['10'] }
	]);
	const courses = exported.courses.filter(
		({ schoolYearSourcedId }) => schoolYearSourcedId === year.sourcedId
	);
	expect(courses.map(({ orgSourcedId }) => orgSourcedId)).toEqual([
		sourceSchoolId,
		destinationSchoolId
	]);
	const courseIds = courses.map(({ sourcedId }) => sourcedId);
	const copiedClasses = exported.classes.filter(({ courseSourcedId }) =>
		courseIds.includes(courseSourcedId)
	);
	expect(
		copiedClasses.map(({ schoolSourcedId, termSourcedIds }) => [schoolSourcedId, termSourcedIds])
	).toEqual([
		[sourceSchoolId, [term.sourcedId]],
		[destinationSchoolId, [term.sourcedId]]
	]);
	expect(exported.academicSessions).toEqual(expect.arrayContaining(baseline.academicSessions));
	expect(exported.classes).toEqual(expect.arrayContaining(baseline.classes));
	expect(exported.enrollments).toEqual(baseline.enrollments);
	expect(getRosterSnapshot(id, 1)?.dataset).toEqual(baseline);
});

test('advances and transfers the same student in one revision while retaining their identity', () => {
	const { id, baseline } = createBaseline();
	const userId = 'student-1';
	const destinationClass = baseline.classes.find(
		({ schoolSourcedId }) => schoolSourcedId === destinationSchoolId
	)!;
	const previousRole = baseline.roles.find(({ userSourcedId }) => userSourcedId === userId)!;
	const previousEnrollment = baseline.enrollments.find(
		({ userSourcedId }) => userSourcedId === userId
	)!;
	const operations = [
		{
			kind: 'school-transfer',
			userId,
			sourceSchoolId,
			destinationSchoolId,
			destinationClassIds: [destinationClass.sourcedId]
		},
		{ kind: 'advance-grade', userIds: [userId] }
	] as const;
	const preview = previewRosterScenario(id, { effectiveDate, operations }, modifiedAt);
	const student = {
		sourcedId: userId,
		grades: ['10'],
		primaryOrgSourcedId: destinationSchoolId,
		enabledUser: true
	};
	const newRole = {
		userSourcedId: userId,
		orgSourcedId: destinationSchoolId,
		beginDate: effectiveDate
	};
	const newEnrollment = {
		userSourcedId: userId,
		schoolSourcedId: destinationSchoolId,
		classSourcedId: destinationClass.sourcedId,
		beginDate: effectiveDate,
		endDate: '2026-12-21'
	};
	expect(preview.changes).toMatchObject([
		{ file: 'users', sourcedId: userId, before: { grades: ['09'] }, after: student },
		{ file: 'roles', before: previousRole, after: { endDate: effectiveDate } },
		{ file: 'roles', after: newRole },
		{ file: 'enrollments', before: previousEnrollment, after: { endDate: effectiveDate } },
		{ file: 'enrollments', after: newEnrollment }
	]);

	const addedRole = preview.changes.find((row) => row.file === 'roles' && !row.before);
	expect(addedRole?.file === 'roles' && addedRole.after?.endDate).toBeUndefined();
	const exported = saveAndExport(id, preview);
	expect(exported.users.filter(({ sourcedId }) => sourcedId === userId)).toMatchObject([student]);
	expect(exported.users).toContainEqual(
		expect.objectContaining({ sourcedId: userId, primaryOrgSourcedId: destinationSchoolId })
	);
	expect(exported.roles.filter(({ userSourcedId }) => userSourcedId === userId)).toMatchObject([
		{ ...previousRole, endDate: effectiveDate },
		{ ...newRole, endDate: undefined }
	]);
	expect(
		exported.enrollments.filter(({ userSourcedId }) => userSourcedId === userId)
	).toMatchObject([{ ...previousEnrollment, endDate: effectiveDate }, newEnrollment]);
	expect(getRosterSnapshot(id, 1)?.dataset).toEqual(baseline);
});

test('flags the same transfer and departure conflict regardless of operation order', () => {
	const { id, baseline } = createBaseline();
	const destinationClass = baseline.classes.find(
		({ schoolSourcedId }) => schoolSourcedId === destinationSchoolId
	)!;
	const transfer = {
		kind: 'school-transfer',
		userId: 'student-1',
		sourceSchoolId,
		destinationSchoolId,
		destinationClassIds: [destinationClass.sourcedId]
	} as const;
	const departure = {
		kind: 'departure',
		group: 'student',
		schoolId: sourceSchoolId,
		grade: '09',
		count: 1
	} as const;

	for (const operations of [
		[transfer, departure],
		[departure, transfer]
	]) {
		expect(() => previewRosterScenario(id, { effectiveDate, operations }, modifiedAt)).toThrow(
			/student-1.*District departure.*School transfer/
		);
	}
	expect(listRosterRevisions(id)).toEqual([{ revision: 1 }]);
	expect(getRosterSnapshot(id)?.dataset).toEqual(baseline);
});

test('flags a section change that a same-day transfer would end immediately', () => {
	const userId = 'student-1';
	const { id, baseline } = createBaseline(userId);
	const [, openSection] = baseline.classes.filter(
		({ schoolSourcedId }) => schoolSourcedId === sourceSchoolId
	);
	const enrollment = baseline.enrollments.find(({ userSourcedId }) => userSourcedId === userId)!;
	const operations = [
		{
			kind: 'class-enrollment-change',
			userId,
			sourceEnrollmentId: enrollment.sourcedId,
			destinationClassId: openSection.sourcedId
		},
		{
			kind: 'school-transfer',
			userId,
			sourceSchoolId,
			destinationSchoolId,
			destinationClassIds: []
		}
	] as const;

	expect(() => previewRosterScenario(id, { effectiveDate, operations }, modifiedAt)).toThrow(
		/student-1.*Class enrollment change.*School transfer/
	);
	expect(listRosterRevisions(id)).toEqual([{ revision: 1 }]);
});

test('flags replacing a staff role for a person selected for departure', () => {
	const { id, baseline } = createBaseline();
	const userId = 'teacher-1';
	const sourceRole = baseline.roles.find(({ userSourcedId }) => userSourcedId === userId)!;
	const teachingAssignment = baseline.enrollments.find(
		({ userSourcedId }) => userSourcedId === userId
	)!;
	const operations = [
		{
			kind: 'departure',
			group: 'staff',
			orgId: sourceSchoolId,
			role: 'teacher',
			count: 1
		},
		{
			kind: 'staff-role-change',
			userId,
			sourceRoleId: sourceRole.sourcedId,
			replacementRole: 'siteAdministrator',
			teachingAssignments: [{ enrollmentId: teachingAssignment.sourcedId, action: 'continue' }]
		}
	] as const;

	expect(() => previewRosterScenario(id, { effectiveDate, operations }, modifiedAt)).toThrow(
		/teacher-1.*District departure.*Staff role change/
	);
	expect(listRosterRevisions(id)).toEqual([{ revision: 1 }]);
});

test.each(['true', 'false'] as const)(
	'flags multiple access choices for the same person (second choice %s)',
	(enabledUser) => {
		const { id } = createBaseline();
		const userId = 'student-1';
		const operations = [
			{ kind: 'access', userId, enabledUser: 'false' },
			{ kind: 'access', userId, enabledUser }
		] as const;

		expect(() => previewRosterScenario(id, { effectiveDate, operations }, modifiedAt)).toThrow(
			/student-1.*only one Access-only change/i
		);
		expect(listRosterRevisions(id)).toEqual([{ revision: 1 }]);
	}
);

test('flags multiple transfers for the same student before a chained move creates a ghost role', () => {
	const { id, baseline } = createBaseline();
	const userId = 'student-1';
	const operations = [
		{
			kind: 'school-transfer',
			userId,
			sourceSchoolId,
			destinationSchoolId,
			destinationClassIds: []
		},
		{
			kind: 'school-transfer',
			userId,
			sourceSchoolId: destinationSchoolId,
			destinationSchoolId: sourceSchoolId,
			destinationClassIds: []
		}
	] as const;

	for (const order of [operations, operations.toReversed()]) {
		expect(() =>
			previewRosterScenario(id, { effectiveDate, operations: order }, modifiedAt)
		).toThrow(/student-1.*only one School transfer/i);
	}
	expect(listRosterRevisions(id)).toEqual([{ revision: 1 }]);
	expect(getRosterSnapshot(id)?.dataset).toEqual(baseline);
});

test('cannot end a saved assignment on its own start date in another scenario', () => {
	const { id } = createBaseline();
	const userId = 'student-1';
	const transfer = {
		kind: 'school-transfer',
		userId,
		sourceSchoolId,
		destinationSchoolId,
		destinationClassIds: []
	} as const;

	const start = previewRosterScenario(id, { effectiveDate, operations: [transfer] }, modifiedAt);
	expect(saveRosterScenario(id, start.token)).toBe(2);
	const reverse = {
		...transfer,
		sourceSchoolId: destinationSchoolId,
		destinationSchoolId: sourceSchoolId
	};
	expect(() =>
		previewRosterScenario(id, { effectiveDate, operations: [reverse] }, modifiedAt)
	).toThrow(/Cannot end assignment .* on the day it begins/);
	expect(listRosterRevisions(id).map(({ revision }) => revision)).toEqual([2, 1]);
});

test('rejects adding a class for a person selected for District departure regardless of operation order', () => {
	const userId = 'student-1';
	const { id, baseline } = createBaseline(userId);
	const [, section] = baseline.classes.filter(
		({ schoolSourcedId }) => schoolSourcedId === sourceSchoolId
	);
	const operations = [
		{
			kind: 'class-placement',
			userId,
			schoolId: sourceSchoolId,
			role: 'student',
			classIds: [section.sourcedId]
		},
		{ kind: 'departure', group: 'student', schoolId: sourceSchoolId, grade: '09', count: 1 }
	] as const;

	for (const order of [operations, operations.toReversed()]) {
		expect(() =>
			previewRosterScenario(id, { effectiveDate, operations: order }, modifiedAt)
		).toThrow(/student-1.*District departure.*Class placement/i);
	}
	expect(listRosterRevisions(id)).toEqual([{ revision: 1 }]);
});

test('reviews and retries a whole rollover against one source, then exports both school years', () => {
	const { id, baseline } = createBaseline();
	const source = getRosterSnapshot(id)!.snapshot;
	const effectiveDate = '2027-08-01';
	const calendar = {
		kind: 'create-school-year',
		title: '2027–2028',
		startDate: effectiveDate,
		endDate: '2028-07-01',
		terms: [{ title: 'Fall', startDate: effectiveDate, endDate: '2027-12-20' }]
	} as const;
	const copy = {
		kind: 'copy-class-schedule',
		sourceYearId: baseline.academicSessions.find((row) => row.type === 'schoolYear')!.sourcedId,
		destination: {
			kind: 'created',
			termMappings: [
				{
					sourceTermId: baseline.academicSessions.find((row) => row.type === 'term')!.sourcedId,
					destinationTerms: [0]
				}
			]
		}
	} as const;
	const schedule = previewRosterScenario(
		id,
		{ effectiveDate, operations: [copy, calendar] },
		modifiedAt
	);
	const [north, south] = schedule.changes
		.filter((row) => row.file === 'classes')
		.map((row) => row.sourcedId);
	const transfer = {
		kind: 'school-transfer',
		userId: 'student-1',
		sourceSchoolId,
		destinationSchoolId,
		destinationClassIds: [south]
	} as const;
	const student = {
		kind: 'class-placement',
		userId: 'student-2',
		schoolId: sourceSchoolId,
		role: 'student',
		classIds: [north]
	} as const;
	const teacher = { ...student, userId: 'teacher-1', role: 'teacher' } as const;
	const gradeOrder = ['09', '10', '11', '12'];
	const userIds = ['student-1', 'student-2'];
	const input = {
		effectiveDate,
		operations: [
			copy,
			calendar,
			transfer,
			{ kind: 'advance-grade', userIds },
			student,
			teacher,
			{ kind: 'graduation', userIds: ['student-4'] }
		]
	} as const;
	const scenario: Scenario = {
		effectiveDate,
		modifiedAt,
		operations: [
			calendar,
			copy,
			transfer,
			{ kind: 'advance-grade', users: { ids: userIds }, gradeOrder },
			student,
			teacher,
			{ kind: 'graduation', users: { ids: ['student-4'] }, gradeOrder }
		]
	};
	const result = applyScenario(source, scenario);
	if (!result.valid) throw new Error(JSON.stringify(result.diagnostics));
	const preview = previewRosterScenario(id, input, modifiedAt);
	expect(preview.snapshot).toEqual(result.data.snapshot);
	expect(preview.summary).toEqual(result.data.summary);
	expect(preview.summary).toMatchObject({
		'users.csv': { updated: 3, added: 0 },
		'roles.csv': { updated: 2, added: 1 },
		'enrollments.csv': { added: 3, updated: 0 },
		'classes.csv': { added: 2 }
	});

	const invalid = { ...teacher, classIds: [south] };
	expect(
		applyScenario(source, { ...scenario, operations: [...scenario.operations, invalid] })
	).toMatchObject({
		valid: false,
		diagnostics: [{ code: 'invalid_class', operationIndex: 7 }]
	});
	expect(() =>
		previewRosterScenario(
			id,
			{ effectiveDate, operations: [...input.operations, invalid] },
			modifiedAt
		)
	).toThrow('destination class');
	expect(getRosterSnapshot(id)!.snapshot).toEqual(source);
	const retry = previewRosterScenario(id, input, modifiedAt);
	expect(retry).toEqual(preview);
	const parsed = saveAndExport(id, retry);
	expect(getRosterSnapshot(id)).toMatchObject({
		generatorScenario: scenario,
		resolvedOperations: result.data.resolvedOperations,
		snapshot: result.data.snapshot
	});
	expect(parsed.users.map((row) => row.sourcedId)).toEqual(
		baseline.users.map((row) => row.sourcedId)
	);
	expect(parsed.users).toContainEqual(
		expect.objectContaining({ sourcedId: 'student-4', enabledUser: false })
	);
	expect(parsed.enrollments.slice(0, baseline.enrollments.length)).toEqual(baseline.enrollments);
	expect(parsed.enrollments.slice(baseline.enrollments.length)).toMatchObject([
		{ userSourcedId: 'student-1', classSourcedId: south },
		{ userSourcedId: 'student-2', classSourcedId: north },
		{ userSourcedId: 'teacher-1', classSourcedId: north }
	]);
});
