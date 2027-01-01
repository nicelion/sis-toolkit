import type { Roster } from '#lib/roster.js';
import type {
	CopyClassSchedule,
	CreateSchoolYear,
	SchoolYearFields,
	SchoolYearOption
} from '#lib/school-year-scenario.js';
import { RosterInputError } from './district-roster';

export function schoolYearOptions(dataset: Roster): SchoolYearOption[] {
	return dataset.academicSessions
		.filter((row) => row.type === 'schoolYear')
		.toSorted((a, b) => b.startDate.localeCompare(a.startDate))
		.map(({ sourcedId, title }) => {
			const courses = new Set(
				dataset.courses
					.filter((course) => course.schoolYearSourcedId === sourcedId)
					.map((course) => course.sourcedId)
			);
			const scheduledTerms = new Set(
				dataset.classes
					.filter((row) => courses.has(row.courseSourcedId))
					.flatMap((row) => row.termSourcedIds)
			);
			return {
				sourcedId,
				title,
				terms: dataset.academicSessions
					.filter((row) => row.type === 'term' && row.parentSourcedId === sourcedId)
					.map(({ title, sourcedId, startDate, endDate }) => ({
						title,
						sourcedId,
						startDate,
						endDate,
						hasClasses: scheduledTerms.has(sourcedId)
					}))
			};
		});
}

export function readSchoolYearFields(fields: FormData): SchoolYearFields {
	const read = (value: FormDataEntryValue | null | undefined) =>
		typeof value === 'string' ? value.trim() : '';
	const termStarts = fields.getAll('schoolYear.term.startDate');
	const termEnds = fields.getAll('schoolYear.term.endDate');
	const mappingPrefix = 'copySchedule.term.';
	return {
		create: fields.get('createSchoolYear') === 'on',
		year: {
			title: read(fields.get('schoolYear.title')),
			startDate: read(fields.get('schoolYear.startDate')),
			endDate: read(fields.get('schoolYear.endDate'))
		},
		terms: fields.getAll('schoolYear.term.title').map((title, index) => ({
			title: read(title),
			startDate: read(termStarts[index]),
			endDate: read(termEnds[index])
		})),
		copy: fields.get('copyClassSchedule') === 'on',
		sourceYearId: read(fields.get('copySchedule.sourceYearId')),
		destination: read(fields.get('copySchedule.destination')),
		termMappings: [...new Set(fields.keys())]
			.filter((name) => name.startsWith(mappingPrefix))
			.map((name) => ({
				sourceTermId: name.slice(mappingPrefix.length),
				destinationTerms: fields.getAll(name).map(read)
			}))
	};
}

export function schoolYearOperations(values: SchoolYearFields) {
	const operations: (CreateSchoolYear | CopyClassSchedule)[] = [];
	if (values.create) {
		operations.push({ kind: 'create-school-year', ...values.year, terms: values.terms });
	}
	if (values.copy) {
		let destination: CopyClassSchedule['destination'];
		if (values.destination === 'created') {
			destination = {
				kind: 'created',
				termMappings: values.termMappings.map(({ sourceTermId, destinationTerms }) => ({
					sourceTermId,
					destinationTerms: destinationTerms.map((index) => {
						if (!/^\d+$/.test(index))
							throw new RosterInputError('Choose a term from the new school year.');
						return Number(index);
					})
				}))
			};
		} else if (values.destination.startsWith('saved:')) {
			destination = {
				kind: 'saved',
				yearId: values.destination.slice('saved:'.length),
				termMappings: values.termMappings
			};
		} else {
			throw new RosterInputError('Choose the destination school year for the schedule.');
		}
		operations.push({
			kind: 'copy-class-schedule',
			sourceYearId: values.sourceYearId,
			destination
		});
	}
	return operations;
}
