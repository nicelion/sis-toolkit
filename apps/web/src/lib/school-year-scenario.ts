import type { TermMapping } from '@nicelion/oneroster-generator';
export type { CopyClassSchedule, CreateSchoolYear } from '@nicelion/oneroster-generator';

export type SessionDates = {
	title: string;
	startDate: string;
	endDate: string;
};

export type SchoolYearOption = {
	sourcedId: string;
	title: string;
	terms: (SessionDates & { sourcedId: string; hasClasses: boolean })[];
};

export type SchoolYearFields = {
	create: boolean;
	year: SessionDates;
	terms: SessionDates[];
	copy: boolean;
	sourceYearId: string;
	destination: string;
	termMappings: TermMapping<string>[];
};

export const blankSession = (): SessionDates => ({ title: '', startDate: '', endDate: '' });
