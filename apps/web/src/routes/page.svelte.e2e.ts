import { createOneRoster } from '@nicelion/oneroster';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { runSimulation, type Simulation } from '@nicelion/oneroster-generator';
import { readFile, writeFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { parseRoster } from '../../tests/parse-roster';

const studentTemplate =
	'{firstName}.{lastName}@{schoolAbbreviation}.{districtAbbreviation}.example.test';

test('creates, reopens, and updates a district profile', async ({ page }) => {
	await page.goto('/');
	await page.getByRole('link', { name: 'New district' }).click();
	await page.getByLabel('District name').fill('Pine Valley School District');
	await page.getByLabel('District abbreviation').fill('pv');
	await page.getByRole('button', { name: 'Schools', exact: true }).click();
	await page.getByLabel('School name').fill('Pine Valley Elementary');
	await page.getByLabel('School abbreviation').fill('elementary');
	await page.getByLabel('Students', { exact: true }).fill('125');
	await page.getByRole('button', { name: 'Add school' }).click();
	await page.getByLabel('School name').nth(1).fill('Pine Valley Middle');
	await page.getByLabel('Students', { exact: true }).nth(1).fill('235');
	const secondSchool = page.getByRole('group', { name: 'School 2', exact: true });
	const secondSchoolOverride = secondSchool.getByLabel('School sourcedId override');
	await secondSchoolOverride.fill('pv-middle');
	await page.getByRole('button', { name: 'District', exact: true }).click();
	await page.getByLabel('Seed').fill('314');
	await page.getByLabel('District sourcedId').fill('pv-district');
	await page.getByRole('button', { name: 'People', exact: true }).click();
	await page.getByLabel('Student prefix').fill('pv-student');
	for (const variable of ['firstName', 'lastName', 'districtAbbreviation', 'schoolAbbreviation']) {
		await expect(page.getByText(`{${variable}}`, { exact: true })).toBeVisible();
	}
	await page.getByLabel('Student email template').fill(studentTemplate);
	const studentPreview = page.getByLabel('Student email preview');
	await expect(studentPreview).toContainText('alex.rivera@elementary.pv.example.test');
	await page.getByLabel('Preview school').selectOption({ label: 'Pine Valley Middle' });
	await expect(studentPreview).toContainText('Enter values for {schoolAbbreviation}.');
	await page.getByRole('button', { name: 'Schools', exact: true }).click();
	await secondSchool.getByLabel('School abbreviation').fill('middle');
	await page.getByRole('button', { name: 'People', exact: true }).click();
	await expect(studentPreview).toContainText('alex.rivera@middle.pv.example.test');
	await page.getByRole('button', { name: 'Save district' }).click();

	const district = page.getByRole('link', { name: 'Pine Valley School District 2 schools' });
	await expect(district).toBeVisible();
	const districtUrl = await district.getAttribute('href');
	await district.click();
	await page.getByRole('link', { name: 'District settings' }).click();
	await expect(page.getByRole('heading', { name: 'Edit district' })).toBeVisible();
	await page.reload();
	await expect(page.getByLabel('District name')).toHaveValue('Pine Valley School District');
	await expect(page.getByLabel('District abbreviation')).toHaveValue('pv');
	await page.getByRole('button', { name: 'Schools', exact: true }).click();
	await expect(page.getByLabel('School name').nth(1)).toHaveValue('Pine Valley Middle');
	await expect(secondSchool.getByLabel('School abbreviation')).toHaveValue('middle');
	await expect(page.getByLabel('Students', { exact: true }).nth(1)).toHaveValue('235');
	await expect(secondSchoolOverride).toHaveValue('pv-middle');
	await page.getByRole('button', { name: 'District', exact: true }).click();
	await expect(page.getByLabel('Seed')).toHaveValue('314');
	await expect(page.getByLabel('District sourcedId')).toHaveValue('pv-district');
	await page.getByRole('button', { name: 'People', exact: true }).click();
	await expect(page.getByLabel('Student prefix')).toHaveValue('pv-student');
	await expect(page.getByLabel('Student email template')).toHaveValue(studentTemplate);

	await page.getByRole('button', { name: 'Schools', exact: true }).click();
	await page.getByLabel('School name').first().fill('Pine Valley Middle');
	await page.getByRole('button', { name: 'Save district' }).click();
	await expect(page.getByRole('alert')).toHaveText('Enter a unique name for Pine Valley Middle.');
	await page.getByRole('button', { name: 'Remove school 1' }).click();
	await page.getByRole('button', { name: 'District', exact: true }).click();
	await page.getByLabel('District name').fill('Pine Valley Unified');
	await page.getByRole('button', { name: 'Save district' }).click();
	const renamedDistrict = page.getByRole('link', { name: 'Pine Valley Unified 1 school' });
	await expect(renamedDistrict).toHaveAttribute('href', districtUrl!);
	await renamedDistrict.click();
	await page.getByRole('link', { name: 'District settings' }).click();
	await page.getByRole('button', { name: 'Schools', exact: true }).click();
	await expect(page.getByLabel('School name')).toHaveValue('Pine Valley Middle');
	await expect(page.getByLabel('School abbreviation')).toHaveValue('middle');
	await expect(page.getByLabel('Students', { exact: true })).toHaveValue('235');
	await expect(page.getByLabel('School sourcedId override')).toHaveValue('pv-middle');
});

test('deletes only the confirmed district and its saved exports', async ({ page, request }) => {
	for (const name of ['Cypress Schools', 'Juniper Schools']) {
		await page.goto('/districts/new');
		await expect(page.getByRole('button', { name: 'Delete district', exact: true })).toHaveCount(0);
		await page.getByLabel('District name').fill(name);
		await page.getByRole('button', { name: 'Schools', exact: true }).click();
		await page.getByLabel('School name').fill(name + ' High');
		await page.getByLabel('Students', { exact: true }).fill('2');
		await page.getByRole('button', { name: 'Save district' }).click();
		await expect(page.getByRole('link', { name: name + ' 1 school' })).toBeVisible();
	}

	const district = page.getByRole('link', { name: 'Juniper Schools 1 school' });
	const districtUrl = (await district.getAttribute('href'))!;
	await district.click();
	await page.getByRole('link', { name: 'Roster exports' }).click();
	await page.getByRole('button', { name: 'Generate baseline' }).click();
	await page.getByRole('button', { name: 'Create complete Bulk export' }).click();
	const downloadUrl = (await page
		.getByRole('link', { name: 'Download ZIP' })
		.getAttribute('href'))!;
	await page.goto(districtUrl);
	await page.getByRole('link', { name: 'District settings' }).click();

	const open = page.getByRole('button', { name: 'Delete district', exact: true });
	const dialog = page.getByRole('dialog', { name: 'Delete district?' });
	await open.click();
	await expect(dialog).toContainText('This will permanently delete Juniper Schools');
	await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
	await dialog.getByRole('button', { name: 'Cancel' }).click();
	await expect(dialog).not.toBeVisible();
	await expect(open).toBeFocused();

	const unconfirmed = await request.post(districtUrl + '?/delete', {
		headers: { origin: new URL(page.url()).origin },
		form: {}
	});
	expect(unconfirmed.status()).toBe(400);
	expect((await request.get(downloadUrl)).status()).toBe(200);

	await open.click();
	await dialog.getByRole('button', { name: 'Delete permanently' }).click();
	await expect(page.getByRole('heading', { name: 'Districts', exact: true })).toBeVisible();
	await expect(district).toHaveCount(0);
	await expect(page.getByRole('link', { name: 'Cypress Schools 1 school' })).toBeVisible();
	expect((await request.get(districtUrl)).status()).toBe(404);
	expect((await request.get(downloadUrl)).status()).toBe(404);
});

test('exports course titles, subjects, and class counts from the school course plan', async ({
	page,
	request
}) => {
	await page.goto('/districts/new');
	await page.getByLabel('District name').fill('Evergreen Schools');
	await page.getByRole('button', { name: 'Schools', exact: true }).click();
	await page.getByLabel('School name').fill('Evergreen High');
	await page.getByRole('button', { name: 'Add school' }).click();
	await page.getByLabel('School name').nth(1).fill('Evergreen Middle');
	const school = page.getByRole('group', { name: 'School 1', exact: true });
	const coursesField = school.getByLabel('Courses', { exact: true });
	const classesField = school.getByLabel('Classes', { exact: true });
	await expect(coursesField).toHaveValue('6');
	await expect(coursesField).not.toBeEditable();
	await expect(classesField).toHaveValue('12');
	await expect(classesField).not.toBeEditable();
	await page.getByRole('button', { name: 'School details for Evergreen High' }).click();
	await expect(page.getByRole('heading', { name: 'Evergreen High' })).toBeVisible();

	const courseRows = page.getByRole('textbox', { name: /^Course title \d+$/ });
	await expect(page.getByLabel('Number of courses')).toHaveCount(0);
	await expect(courseRows).toHaveCount(6);
	await expect(courseRows.first()).toHaveAttribute('placeholder', /.+/);
	await expect(page.getByLabel('Subjects for course 1', { exact: true })).not.toContainText(
		'Select subjects'
	);
	await expect(page.getByLabel('Classes for course 6')).toHaveAttribute('placeholder', '2');
	for (const index of [6, 5, 4, 3]) {
		await page.getByRole('button', { name: `Remove course ${index}` }).click();
	}
	await expect(courseRows).toHaveCount(2);
	const choose = page.getByRole('button', { name: 'Choose SCED for course 1', exact: true });
	await page.getByLabel('Classes for course 1').fill('6');
	await choose.click();
	const picker = page.getByRole('dialog', { name: 'Choose SCED for course 1' });
	await picker.getByRole('searchbox').fill('01029');
	await picker.getByRole('button', { name: /Language Arts \(grade 1\) SCED 01029/ }).click();
	await expect(courseRows.first()).toHaveValue('Language Arts (grade 1)');
	await expect(page.getByText(/SCED 01029 · All school grades/)).toBeVisible();
	await choose.click();
	await picker.getByRole('searchbox').fill('02052');
	await picker.getByRole('button', { name: /Algebra I SCED 02052/ }).click();
	await expect(courseRows.first()).toHaveValue('Algebra I');
	await expect(page.getByLabel('Subjects for course 1', { exact: true })).toContainText(
		'Mathematics'
	);
	await expect(page.getByLabel('Classes for course 1')).toHaveValue('6');
	await expect(courseRows).toHaveCount(2);
	await courseRows.first().fill('Local Algebra');
	await expect(page.locator('input[name=scedCode]').first()).toHaveValue('');
	await choose.click();
	await picker.getByRole('button', { name: 'Use automatic title and subject' }).click();
	await expect(courseRows.first()).toHaveValue('');
	await expect(courseRows.first()).toHaveAttribute('placeholder', /.+/);
	await choose.click();
	await picker.getByRole('searchbox').fill('02052');
	await picker.getByRole('button', { name: /Algebra I SCED 02052/ }).click();
	const titles = ['Algebra II', 'Introduction to Robotics'];
	for (const [index, title] of titles.entries()) {
		await page.getByLabel(`Course title ${index + 1}`, { exact: true }).fill(title);
	}
	const subjectPicker = page.getByLabel('Subjects for course 1', { exact: true });
	await subjectPicker.click();
	const subjectOptions = page.getByRole('group', { name: 'Subjects for course 1', exact: true });
	await subjectOptions.getByRole('checkbox', { name: 'Mathematics', exact: true }).check();
	await subjectOptions
		.getByRole('checkbox', { name: 'Life and Physical Sciences', exact: true })
		.check();
	await expect(subjectPicker).toContainText('Mathematics, Life and Physical Sciences');
	await page.getByLabel('Classes for course 1').fill('6');
	await page.getByLabel('Classes for course 2').fill('0');
	await page.getByRole('button', { name: 'Add course' }).click();
	await expect(courseRows).toHaveCount(3);
	await expect(page.getByLabel('Classes for course 3')).toHaveAttribute('placeholder', '4');
	await expect(page.getByLabel('Teachers', { exact: true })).toHaveCount(0);
	await expect(page.getByLabel('Maximum classes per teacher')).toHaveValue('');
	await page.getByRole('button', { name: 'Save course plan' }).click();
	await page.getByRole('button', { name: 'Schools', exact: true }).click();
	await expect(coursesField).toHaveValue('3');
	await expect(coursesField).not.toBeEditable();
	await expect(classesField).toHaveValue('10');
	await expect(classesField).not.toBeEditable();
	await expect(school.getByLabel('Teachers', { exact: true })).toHaveValue('10');
	const middleSchoolFields = page.getByRole('group', { name: 'School 2', exact: true });
	await expect(middleSchoolFields.getByLabel('Classes', { exact: true })).toHaveValue('12');
	await expect(middleSchoolFields.getByLabel('Classes', { exact: true })).not.toBeEditable();
	await expect(middleSchoolFields.getByLabel('Courses', { exact: true })).not.toBeEditable();

	await page.getByRole('button', { name: 'School details for Evergreen High' }).click();
	await expect(page.getByRole('heading', { name: 'Evergreen High' })).toBeVisible();
	const schoolUrl = page.url();
	await page.reload();
	await expect(page.getByLabel('Course title 2', { exact: true })).toHaveValue(titles[1]);
	await expect(subjectPicker).toContainText('Mathematics, Life and Physical Sciences');
	await expect(page.getByLabel('Classes for course 1')).toHaveValue('6');
	await expect(page.getByLabel('Classes for course 2')).toHaveValue('0');
	await expect(courseRows).toHaveCount(3);
	await page.getByRole('link', { name: 'District settings' }).click();
	await page.getByRole('button', { name: 'Schools', exact: true }).click();
	await expect(classesField).toHaveValue('10');
	await page.getByRole('link', { name: 'Roster exports' }).click();
	await page.getByRole('button', { name: 'Generate baseline' }).click();
	await page.getByRole('button', { name: 'Create complete Bulk export' }).click();

	const zip = await request.get(
		(await page.getByRole('link', { name: 'Download ZIP' }).getAttribute('href'))!
	);
	const parsed = parseRoster(await zip.body());
	const { orgs, roles, courses, classes } = parsed;
	const highSchool = orgs.find((org) => org.name === 'Evergreen High')!;
	const middleSchool = orgs.find((org) => org.name === 'Evergreen Middle')!;
	const highSchoolCourses = courses.filter(
		(course) => course.orgSourcedId === highSchool.sourcedId
	);
	expect(highSchoolCourses.slice(0, 2).map((course) => course.title)).toEqual(titles);
	const generated = highSchoolCourses[2];
	expect(generated.courseCode).toMatch(/^\d{5}$/);
	expect(generated.subjectCodes).toEqual([generated.courseCode!.slice(0, 2)]);
	expect(highSchoolCourses.map((course) => course.subjects)).toEqual([
		['Mathematics', 'Life and Physical Sciences'],
		[titles[1]],
		[expect.any(String)]
	]);
	const algebraClasses = classes.filter(
		(row) => row.courseSourcedId === highSchoolCourses[0].sourcedId
	);
	expect(algebraClasses.map((row) => row.subjects)).toEqual(
		Array.from({ length: 6 }, () => ['Mathematics', 'Life and Physical Sciences'])
	);
	expect(courses.filter((course) => course.orgSourcedId === middleSchool.sourcedId)).toHaveLength(
		6
	);
	expect(
		highSchoolCourses.map(
			(course) => classes.filter((row) => row.courseSourcedId === course.sourcedId).length
		)
	).toEqual([6, 0, 4]);
	expect(classes.filter((row) => row.schoolSourcedId === middleSchool.sourcedId)).toHaveLength(12);
	expect(
		roles.filter((row) => row.role === 'teacher' && row.orgSourcedId === highSchool.sourcedId)
	).toHaveLength(10);

	await page.goto(schoolUrl);
	await expect(
		page.getByText('Course setup is read-only after baseline generation.')
	).toBeVisible();
	await expect(page.getByLabel('Course title 1', { exact: true })).toHaveValue('Algebra II');
	await expect(page.getByLabel('Subjects for course 1')).not.toBeEditable();
	await expect(page.getByRole('button', { name: 'Save course plan' })).toHaveCount(0);
});

test('edits and deletes saved courses while preserving school copies', async ({ page }) => {
	await page.goto('/');
	const catalog = page.getByRole('region', { name: 'Courses' });
	await expect(catalog.getByText('Predefined courses')).toHaveCount(0);
	const savedCourses = catalog.getByRole('list', { name: 'Saved courses' });
	const newCourse = catalog.getByRole('button', { name: 'New course' });
	const dialog = page.getByRole('dialog', { name: 'New course' });
	const title = dialog.getByLabel('Course title');
	const subjects = dialog.getByLabel('Subjects', { exact: true });
	const subjectOptions = dialog.getByRole('group', { name: 'Subjects', exact: true });
	const chooseSubjects = async () => {
		if (!(await subjectOptions.isVisible())) await subjects.click();
		await subjectOptions
			.getByRole('checkbox', { name: 'Life and Physical Sciences', exact: true })
			.check();
		await subjectOptions
			.getByRole('checkbox', { name: 'Social Sciences and History', exact: true })
			.check();
	};
	await expect(page.getByLabel('Course title')).toBeHidden();
	await newCourse.click();
	await expect(title).toBeFocused();
	await title.fill('   ');
	await chooseSubjects();
	await dialog.getByRole('button', { name: 'Add course' }).click();
	await expect(dialog.getByRole('alert')).toHaveText('Enter a course title.');
	await expect(subjects).toContainText('Life and Physical Sciences, Social Sciences and History');
	await dialog.getByRole('button', { name: 'Cancel' }).click();
	await expect(dialog).toBeHidden();
	await expect(newCourse).toBeFocused();

	await newCourse.click();
	await expect(subjects).toContainText('Select subjects');
	await expect(dialog.getByRole('alert')).toHaveCount(0);
	await title.fill('Environmental Science');
	await chooseSubjects();
	await dialog.getByRole('button', { name: 'Add course' }).click();
	await expect(dialog).toBeHidden();
	await expect(savedCourses).toContainText('Environmental Science');
	await page.reload();
	await expect(savedCourses).toContainText(
		'Life and Physical Sciences, Social Sciences and History'
	);

	await page.getByRole('link', { name: 'New district' }).click();
	await page.getByLabel('District name').fill('Lakeview Schools');
	await page.getByRole('button', { name: 'Schools', exact: true }).click();
	await page.getByLabel('School name').fill('Lakeview High');
	await page.getByRole('button', { name: 'Add school' }).click();
	await page.getByLabel('School name').nth(1).fill('Lakeview Middle');
	const copyCourse = async (label: string) => {
		await page.getByLabel('Course to add').selectOption({ label });
		await page.getByRole('button', { name: 'Add course' }).click();
	};
	await page.getByRole('button', { name: 'School details for Lakeview High' }).click();
	await copyCourse(
		'Environmental Science · Life and Physical Sciences, Social Sciences and History'
	);
	await expect(page.getByLabel('Course title 7', { exact: true })).toHaveValue(
		'Environmental Science'
	);
	const copiedSubjects = page.getByLabel('Subjects for course 7', { exact: true });
	const scedSubjects = page.getByLabel('Subjects for course 9', { exact: true });
	await expect(copiedSubjects).toContainText(
		'Life and Physical Sciences, Social Sciences and History'
	);
	await page.getByLabel('Course title 7', { exact: true }).fill('Honors Environmental Science');
	await page.getByLabel('Classes for course 7').fill('4');

	await expect(page.getByLabel('Course to add')).toHaveValue('');
	await page.getByLabel('Course to add').selectOption('custom');
	await page.getByRole('button', { name: 'Add course' }).click();
	await page.getByLabel('Course title 8', { exact: true }).fill('Local Field Studies');
	await page.getByLabel('Search SCED').fill('01029');
	await page.getByLabel('Course to add').selectOption('01029');
	await page.getByRole('button', { name: 'Add course' }).click();
	await expect(page.getByLabel('Course title 9', { exact: true })).toHaveValue(
		'Language Arts (grade 1)'
	);
	await expect(scedSubjects).toContainText('English Language and Literature');
	await expect(page.locator('input[name=scedCode]').nth(8)).toHaveValue('01029');
	await page.getByRole('button', { name: 'Save course plan' }).click();

	await page.getByRole('link', { name: 'All districts' }).click();
	const editCourse = savedCourses.getByRole('button', {
		name: 'Actions for Environmental Science'
	});
	const editMenu = savedCourses.getByRole('menu', { name: 'Actions for Environmental Science' });
	const editAction = editMenu.getByRole('menuitem', { name: 'Edit', exact: true });
	const deleteAction = editMenu.getByRole('menuitem', { name: 'Delete', exact: true });
	const editDialog = page.getByRole('dialog', { name: 'Edit course' });
	const editTitle = editDialog.getByLabel('Course title');
	const editSubjects = editDialog.getByLabel('Subjects', { exact: true });
	const editSubjectOptions = editDialog.getByRole('group', { name: 'Subjects', exact: true });
	await expect(editMenu).toBeHidden();
	await editCourse.press('ArrowDown');
	await expect(editAction).toBeFocused();
	await editAction.press('ArrowDown');
	await expect(deleteAction).toBeFocused();
	await deleteAction.press('Escape');
	await expect(editMenu).toBeHidden();
	await expect(editCourse).toBeFocused();
	await editCourse.click();
	await editAction.press('Enter');
	await expect(editTitle).toHaveValue('Environmental Science');
	await expect(editSubjects).toContainText(
		'Life and Physical Sciences, Social Sciences and History'
	);
	await editTitle.fill('Discarded title');
	await editDialog.getByRole('button', { name: 'Cancel' }).click();
	await expect(editCourse).toBeFocused();
	await editCourse.click();
	await editAction.click();
	await expect(editTitle).toHaveValue('Environmental Science');
	await editTitle.fill('Environmental Systems');
	await editSubjects.click();
	await editSubjectOptions
		.getByRole('checkbox', { name: 'Social Sciences and History', exact: true })
		.uncheck();
	await editSubjectOptions.getByText('More subjects', { exact: true }).click();
	await editSubjectOptions
		.getByRole('checkbox', { name: 'Engineering and Technology', exact: true })
		.check();
	await editDialog.getByRole('button', { name: 'Save changes' }).click();
	await expect(editDialog).toBeHidden();
	await expect(savedCourses.getByRole('listitem')).toHaveCount(1);
	await expect(savedCourses).toContainText('Environmental Systems');
	await expect(savedCourses).toContainText(
		'Life and Physical Sciences, Engineering and Technology'
	);
	await expect(savedCourses).not.toContainText('Environmental Science');

	await page.getByRole('link', { name: 'Lakeview Schools 2 schools' }).click();
	await page.getByRole('link', { name: 'District settings' }).click();
	await page.getByRole('button', { name: 'Schools', exact: true }).click();
	await page.getByRole('button', { name: 'School details for Lakeview Middle' }).click();
	await expect(page.getByRole('option', { name: 'Local Field Studies' })).toHaveCount(0);
	await copyCourse(
		'Environmental Systems · Life and Physical Sciences, Engineering and Technology'
	);
	await expect(page.getByLabel('Course title 7', { exact: true })).toHaveValue(
		'Environmental Systems'
	);
	await expect(copiedSubjects).toContainText(
		'Life and Physical Sciences, Engineering and Technology'
	);
	await expect(page.getByLabel('Classes for course 7')).toHaveValue('');
	await page.getByRole('button', { name: 'Save course plan' }).click();

	await page.getByRole('link', { name: 'All districts' }).click();
	await newCourse.click();
	await title.fill('Digital Design');
	await dialog.getByRole('button', { name: 'Add course' }).click();
	await expect(savedCourses).toContainText('Digital Design');
	const deleteCourse = savedCourses.getByRole('button', {
		name: 'Actions for Environmental Systems'
	});
	const deleteMenu = savedCourses.getByRole('menu', { name: 'Actions for Environmental Systems' });
	const deleteDialog = page.getByRole('dialog', { name: 'Delete saved course?' });
	await deleteCourse.click();
	await expect(deleteMenu).toBeVisible();
	await catalog.getByRole('heading', { name: 'Saved courses', exact: true }).click();
	await expect(deleteMenu).toBeHidden();
	await deleteCourse.click();
	await deleteMenu.getByRole('menuitem', { name: 'Delete', exact: true }).click();
	await expect(deleteDialog).toContainText('Environmental Systems');
	await expect(deleteDialog).toContainText('Schools will keep any copies already in their plans.');
	await expect(deleteDialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
	await deleteDialog.getByRole('button', { name: 'Cancel' }).click();
	await expect(deleteCourse).toBeFocused();
	await expect(savedCourses).toContainText('Environmental Systems');
	await deleteCourse.click();
	await deleteMenu.getByRole('menuitem', { name: 'Delete', exact: true }).click();
	await deleteDialog.getByRole('button', { name: 'Delete course' }).click();
	await expect(deleteDialog).toBeHidden();
	await expect(savedCourses.getByRole('listitem')).toHaveCount(1);
	await expect(savedCourses).toContainText('Digital Design');

	await page.getByRole('link', { name: 'Lakeview Schools 2 schools' }).click();
	await page.getByRole('link', { name: 'District settings' }).click();
	await page.getByRole('button', { name: 'Schools', exact: true }).click();
	await page.getByRole('button', { name: 'School details for Lakeview Middle' }).click();
	await expect(
		page.getByLabel('Course to add').locator('option').filter({ hasText: 'Environmental Systems' })
	).toHaveCount(0);
	await expect(page.getByLabel('Course title 7', { exact: true })).toHaveValue(
		'Environmental Systems'
	);
	await expect(copiedSubjects).toContainText(
		'Life and Physical Sciences, Engineering and Technology'
	);
	await page.getByRole('link', { name: 'District settings' }).click();
	await page.getByRole('button', { name: 'Schools', exact: true }).click();
	await page.getByRole('button', { name: 'School details for Lakeview High' }).click();
	await expect(page.getByLabel('Course title 7', { exact: true })).toHaveValue(
		'Honors Environmental Science'
	);
	await expect(copiedSubjects).toContainText(
		'Life and Physical Sciences, Social Sciences and History'
	);
	await expect(page.getByLabel('Classes for course 7')).toHaveValue('4');
	await expect(page.getByLabel('Course title 8', { exact: true })).toHaveValue(
		'Local Field Studies'
	);
	await expect(page.getByLabel('Course title 9', { exact: true })).toHaveValue(
		'Language Arts (grade 1)'
	);
	await expect(scedSubjects).toContainText('English Language and Literature');
	await expect(page.locator('input[name=scedCode]').nth(8)).toHaveValue('01029');
});

test('preserves previously saved subject labels when editing a course', async ({
	page,
	request
}) => {
	await page.goto('/');
	// Submit the original text-field payload to represent a course saved before the picker.
	const saved = await request.post('/?/saveCourse', {
		headers: { accept: 'text/html', origin: new URL(page.url()).origin },
		form: { title: 'Legacy Field Studies', subjects: 'Local Studies' },
		maxRedirects: 0
	});
	expect(saved.status()).toBe(303);
	await page.reload();
	await page.getByRole('button', { name: 'Actions for Legacy Field Studies' }).click();
	await page.getByRole('menuitem', { name: 'Edit' }).click();
	const dialog = page.getByRole('dialog', { name: 'Edit course' });
	await dialog.getByLabel('Subjects', { exact: true }).click();
	const savedSubject = dialog.getByRole('checkbox', { name: 'Local Studies' });
	await expect(savedSubject).toBeChecked();
	await savedSubject.uncheck();
	await savedSubject.check();
	await dialog.getByRole('checkbox', { name: 'Social Sciences and History' }).check();
	await dialog.getByRole('button', { name: 'Save changes' }).click();
	const card = page.getByRole('listitem').filter({ hasText: 'Legacy Field Studies' });
	await expect(card).toContainText('Local Studies, Social Sciences and History');
});

test('downloads a two-school baseline and exports dated arrivals and rollover assignments', async ({
	page,
	request
}) => {
	await page.goto('/districts/new');
	await page.getByLabel('District name').fill('Maple Ridge Schools');
	await page.getByRole('button', { name: 'Families', exact: true }).click();
	await page.getByLabel('Family contacts').selectOption('fixed');
	await page.getByRole('button', { name: 'District', exact: true }).click();
	await page.getByLabel('District abbreviation').fill('maple');
	await page.getByRole('button', { name: 'Schools', exact: true }).click();
	await page.getByLabel('School name').fill('Maple Elementary');
	await page.getByLabel('School abbreviation').fill('elementary');
	await page.getByRole('button', { name: 'Add school' }).click();
	await page.getByLabel('School name').nth(1).fill('Maple Middle');
	await page.getByLabel('School abbreviation').nth(1).fill('middle');
	await page.getByLabel('School sourcedId override').nth(1).fill('maple-middle');
	await page.getByRole('button', { name: 'Calendar', exact: true }).click();
	await page.getByLabel('Term name').fill('Autumn 2026');
	await page.getByLabel('Term start').fill('2026-09-01');
	await page.getByRole('button', { name: 'People', exact: true }).click();
	await page.getByLabel('Student email template').fill(studentTemplate);
	await page.getByRole('button', { name: 'Schools', exact: true }).click();
	const elementaryGrades = page
		.getByRole('group', { name: 'School 1', exact: true })
		.getByRole('group', { name: 'Grade Levels' });
	const middleGrades = page
		.getByRole('group', { name: 'School 2', exact: true })
		.getByRole('group', { name: 'Grade Levels' });
	for (const grade of [9, 10, 11, 12]) {
		await elementaryGrades.getByRole('checkbox', { name: 'Grade ' + grade, exact: true }).uncheck();
	}
	await page.getByRole('button', { name: 'Save district' }).click();
	await expect(page.getByRole('alert')).toHaveText(
		'Select at least one valid grade level for Maple Elementary.'
	);
	await expect(middleGrades.getByRole('checkbox', { name: 'Grade 9', exact: true })).toBeChecked();
	await elementaryGrades.getByRole('checkbox', { name: 'Kindergarten' }).check();
	await elementaryGrades.getByRole('checkbox', { name: 'Grade 1', exact: true }).check();
	await page.getByRole('button', { name: 'Save district' }).click();
	await page.getByRole('link', { name: 'Maple Ridge Schools 2 schools' }).click();
	await page.getByRole('link', { name: 'District settings' }).click();
	await page.getByRole('button', { name: 'Schools', exact: true }).click();
	await expect(elementaryGrades.getByRole('checkbox', { name: 'Kindergarten' })).toBeChecked();
	await expect(
		elementaryGrades.getByRole('checkbox', { name: 'Grade 1', exact: true })
	).toBeChecked();
	await expect(
		elementaryGrades.getByRole('checkbox', { name: 'Grade 9', exact: true })
	).not.toBeChecked();
	await page.getByRole('link', { name: 'Roster exports' }).click();
	await page.getByRole('button', { name: 'Generate baseline' }).click();
	await expect(page.getByRole('button', { name: 'Create complete Bulk export' })).toBeVisible();

	await page.getByText('Custom file-selection test', { exact: true }).click();
	await page.getByRole('button', { name: 'Clear all' }).click();
	await page.getByRole('checkbox', { name: /enrollments.csv/ }).check();
	await expect(page.getByRole('checkbox', { name: /^courses.csv/ })).toBeChecked();
	await expect(page.getByRole('checkbox', { name: /^courses.csv/ })).toBeDisabled();
	await page.getByRole('button', { name: 'Clear all' }).click();
	await page.getByRole('checkbox', { name: /^orgs.csv/ }).check();
	await page.getByRole('button', { name: 'Create complete Bulk export' }).click();
	const files = page.getByRole('navigation', { name: 'Export files' });
	await expect(files.getByRole('link')).toHaveCount(8);
	await expect(page.getByRole('cell', { name: 'file.userResources' })).toBeVisible();

	const firstUrl = page.url();
	const download = page.getByRole('link', { name: 'Download ZIP' });
	const downloadUrl = (await download.getAttribute('href'))!;
	const originalZip = await request.get(downloadUrl);
	expect(originalZip.headers()['content-type']).toBe('application/zip');
	const originalBytes = await originalZip.body();
	const parsed = parseRoster(originalBytes);
	expect(parsed.orgs.map((org) => org.name)).toEqual([
		'Maple Ridge Schools',
		'Maple Elementary',
		'Maple Middle'
	]);
	const [, elementary, middle] = parsed.orgs;
	const students = new Set(
		parsed.roles.filter((row) => row.role === 'student').map((row) => row.userSourcedId)
	);
	const gradeLists = (schoolId: string) =>
		parsed.users
			.filter((user) => students.has(user.sourcedId) && user.primaryOrgSourcedId === schoolId)
			.map(({ grades }) => grades);
	const elementaryStudentGrades = gradeLists(elementary.sourcedId);
	expect(elementaryStudentGrades).toHaveLength(100);
	expect(elementaryStudentGrades.filter(([grade]) => grade === 'KG')).toHaveLength(50);
	expect(elementaryStudentGrades.filter(([grade]) => grade === '01')).toHaveLength(50);
	expect(new Set(gradeLists(middle.sourcedId).flat())).toEqual(new Set(['09', '10', '11', '12']));
	const elementaryCourses = parsed.courses.filter(
		({ orgSourcedId }) => orgSourcedId === elementary.sourcedId
	);
	expect(new Set(elementaryCourses.flatMap((course) => course.grades))).toEqual(
		new Set(['KG', '01'])
	);
	for (const course of elementaryCourses) {
		expect(course.grades).toHaveLength(1);
		const label = course.grades?.[0] === 'KG' ? 'kindergarten' : 'grade 1';
		expect(course.title.toLowerCase()).toContain(label);
	}
	expect(parsed.academicSessions[1]).toMatchObject({
		title: 'Autumn 2026',
		startDate: '2026-09-01'
	});
	expect(
		parsed.users.find(
			(user) => students.has(user.sourcedId) && user.primaryOrgSourcedId === 'maple-middle'
		)?.email
	).toMatch(/@middle\.maple\.example\.test$/);

	await files.getByRole('link', { name: /^users.csv/ }).click();
	await expect(page.getByRole('table').getByRole('row')).toHaveCount(101);
	await expect(page.getByRole('columnheader', { name: 'primaryOrgSourcedId' })).toBeVisible();
	await page.getByRole('link', { name: 'Next' }).click();
	await expect(page.getByText(/Rows 101–200 of/)).toBeVisible();
	await expect(
		page.getByRole('table').getByRole('row').nth(1).getByRole('cell').first()
	).toHaveText(parsed.users[100].sourcedId);
	await page.getByRole('searchbox', { name: 'Search rows' }).fill('maple-middle');
	await page.getByRole('button', { name: 'Search', exact: true }).click();
	await expect(page.getByText(/Rows 1–100 of 312/)).toBeVisible();

	await page.getByRole('link', { name: 'Roster exports' }).click();
	await page.getByRole('link', { name: 'District settings' }).click();
	await page.getByRole('button', { name: 'Schools', exact: true }).click();
	await page.getByLabel('School name').first().fill('Renamed Elementary');
	await page.getByLabel('Students', { exact: true }).first().fill('1');
	await page.getByRole('button', { name: 'Save district' }).click();
	await page.getByRole('link', { name: 'Maple Ridge Schools 2 schools' }).click();
	await expect(page.getByRole('link', { name: /Maple Elementary/ })).toBeVisible();
	await page.getByRole('link', { name: 'Roster exports' }).click();

	await page.getByText('Custom file-selection test', { exact: true }).click();
	await page.getByRole('button', { name: 'Clear all' }).click();
	await page.getByRole('checkbox', { name: /^orgs.csv/ }).check();
	await page.getByRole('button', { name: 'Create custom export' }).click();
	await expect(page.getByText(/bulk-custom-files/)).toBeVisible();
	await expect(files.getByRole('link')).toHaveCount(2);
	await expect(page.getByRole('row', { name: 'file.users absent' })).toBeVisible();
	await files.getByRole('link', { name: /^orgs.csv/ }).click();
	await expect(page.getByRole('cell', { name: 'Maple Elementary' })).toBeVisible();
	await expect(page.getByRole('cell', { name: 'Renamed Elementary' })).toHaveCount(0);
	await page.getByRole('link', { name: 'Roster exports' }).click();
	await expect(page.getByRole('heading', { name: 'Export history' })).toBeVisible();
	await expect(page.getByRole('link', { name: 'Download ZIP' })).toHaveCount(2);
	await page.goto(firstUrl);
	expect(await (await request.get(downloadUrl)).body()).toEqual(originalBytes);

	await page.getByRole('link', { name: 'Roster exports' }).click();
	await page.getByRole('link', { name: 'District settings' }).click();
	await page.getByRole('link', { name: 'Roster changes' }).click();
	await page.getByLabel('Effective date').fill('2026-10-01');
	await page.getByRole('checkbox', { name: 'Student arrivals' }).check();
	await page.getByLabel('Student arrival school').selectOption('maple-middle');
	await page.getByLabel('Arrival grade').selectOption('10');
	await page.getByLabel('Student arrival count').fill('2');
	await page.getByLabel('Parents per arriving student').fill('1');
	await page.getByText('Change generation settings').click();
	await page.getByLabel('Generation settings JSON').fill(
		JSON.stringify({
			defaults: { emails: { student: '{sourcedId}@new.test' } }
		})
	);
	const firstClass = parsed.classes.find(
		({ schoolSourcedId }) => schoolSourcedId === 'maple-middle'
	)!;
	await page
		.getByRole('group', { name: 'Initial class enrollments' })
		.getByRole('checkbox', { name: new RegExp(firstClass.classCode!) })
		.check();
	await page.getByRole('button', { name: 'Preview changes' }).click();

	const preview = page.getByRole('region', { name: 'Scenario preview' });
	await expect(preview.getByText('Effective 2026-10-01 · From revision 1')).toBeVisible();
	await expect(preview.getByText('beginDate', { exact: true })).toHaveCount(6);
	await expect(preview.getByRole('cell', { name: /@new\.test$/ })).toHaveCount(2);
	await page.getByRole('button', { name: 'Save roster scenario' }).click();
	await expect(page.getByRole('heading', { name: 'Roster revision 2' })).toBeVisible();
	await page.getByRole('button', { name: 'Create complete Bulk export' }).click();

	const startedDownload = page.waitForEvent('download');
	await page.getByRole('link', { name: 'Download ZIP' }).click();
	const scenarioZip = await startedDownload;
	const downloaded = parseRoster(await readFile(await scenarioZip.path()));
	const [parentA, studentA, parentB, studentB] = downloaded.users.slice(parsed.users.length);
	const arrivals = [studentA, studentB];
	for (const [student, parent] of [
		[studentA, parentA],
		[studentB, parentB]
	]) {
		expect(student.email).toBe(student.sourcedId + '@new.test');
		expect(student.agentSourcedIds).toEqual([parent.sourcedId]);
		expect(parent.agentSourcedIds).toEqual([student.sourcedId]);
	}
	expect(arrivals).toMatchObject([
		{ grades: ['10'], primaryOrgSourcedId: 'maple-middle' },
		{ grades: ['10'], primaryOrgSourcedId: 'maple-middle' }
	]);
	expect(downloaded.enrollments.slice(parsed.enrollments.length)).toMatchObject(
		arrivals.map(({ sourcedId }) => ({
			userSourcedId: sourcedId,
			classSourcedId: firstClass.sourcedId,
			beginDate: '2026-10-01'
		}))
	);

	await page.getByRole('link', { name: 'Roster exports' }).click();
	await page.getByRole('link', { name: 'District settings' }).click();
	await page.getByRole('link', { name: 'Roster changes' }).click();
	await page.getByLabel('Effective date').fill('2027-08-01');
	await page.getByRole('checkbox', { name: 'Create a school year' }).check();
	await page.getByLabel('School year name').fill('2027–2028');
	await page.getByLabel('School year start').fill('2027-08-01');
	await page.getByLabel('School year end').fill('2028-07-01');
	const term = page.getByRole('group', { name: 'Term 1', exact: true });
	await term.getByLabel('Name').fill('Autumn 2027');
	await term.getByLabel('Start').fill('2027-08-01');
	await term.getByLabel('End').fill('2027-12-20');
	await page.getByRole('checkbox', { name: 'Copy a class schedule' }).check();
	await page
		.getByRole('group', { name: 'Copy from Autumn 2026' })
		.getByRole('checkbox', { name: 'Autumn 2027' })
		.check();
	await page.getByRole('button', { name: 'Preview copied classes' }).click();
	await expect(page.getByText('Copied classes are ready to select.')).toBeVisible();
	await expect(page.getByRole('button', { name: 'Save roster scenario' })).toHaveCount(0);

	const returning = parsed.users.find(
		(user) =>
			students.has(user.sourcedId) && user.primaryOrgSourcedId === firstClass.schoolSourcedId
	)!;
	await page.getByRole('checkbox', { name: 'Class placement' }).check();
	await page.getByLabel('Person to place').selectOption(returning.sourcedId);
	await page.getByLabel('Placement school').selectOption(firstClass.schoolSourcedId);
	await page.getByLabel('Placement role').selectOption('student');
	const placement = page
		.getByRole('group', { name: 'Classes to join' })
		.getByRole('checkbox', { name: /copy-class-2028/ })
		.first();
	const placementClassId = (await placement.getAttribute('value'))!;
	await placement.check();
	const teacher = parsed.roles.find(
		(row) => row.role === 'teacher' && row.orgSourcedId === firstClass.schoolSourcedId
	)!;
	await page.getByRole('button', { name: 'Add another placement' }).click();
	const second = page.getByRole('group', { name: 'Placement 2', exact: true });
	await second.getByLabel('Person to place').selectOption(teacher.userSourcedId);
	await second.getByLabel('Placement school').selectOption(firstClass.schoolSourcedId);
	await second.getByLabel('Placement role').selectOption('teacher');
	await second.locator(`input[value="${placementClassId}"]`).check();

	const graduate = parsed.users.find(
		(user) => students.has(user.sourcedId) && user.grades.includes('12')
	)!;
	await page.getByRole('checkbox', { name: 'Advance grades' }).check();
	await page
		.getByRole('group', { name: 'Students to advance' })
		.getByRole('checkbox', { name: new RegExp(returning.sourcedId + ' ·') })
		.check();
	await page.getByRole('checkbox', { name: 'Graduation', exact: true }).check();
	await page
		.getByRole('group', { name: 'Grade 12 students to graduate' })
		.getByRole('checkbox', { name: new RegExp(graduate.sourcedId + '$') })
		.check();

	await page.getByRole('checkbox', { name: 'Student arrivals' }).check();
	await page.getByLabel('Student arrival school').selectOption(firstClass.schoolSourcedId);
	await page.getByLabel('Arrival grade').selectOption('10');
	await page.getByLabel('Student arrival count').fill('1');
	await page.getByLabel('Parents per arriving student').fill('0');
	await page
		.getByRole('group', { name: 'Initial class enrollments' })
		.locator(`input[value="${placementClassId}"]`)
		.check();

	const transferring = parsed.users.find(
		(user) =>
			students.has(user.sourcedId) && user.primaryOrgSourcedId !== firstClass.schoolSourcedId
	)!;
	await page.getByRole('checkbox', { name: 'School transfer' }).check();
	await page.getByLabel('Student transferring').selectOption(transferring.sourcedId);
	await page.getByLabel('School to leave').selectOption(transferring.primaryOrgSourcedId!);
	await page
		.getByRole('combobox', { name: 'Destination school', exact: true })
		.selectOption(firstClass.schoolSourcedId);
	await page
		.getByRole('group', { name: 'Destination classes (optional)' })
		.locator(`input[value="${placementClassId}"]`)
		.check();

	await page.getByRole('button', { name: 'Preview changes' }).click();
	await expect(
		preview.getByText('enrollments.csv · 4 added · 0 updated · 0 removed')
	).toBeVisible();
	await expect(preview.getByText('Effective 2027-08-01 · From revision 2')).toBeVisible();
	await page.getByRole('button', { name: 'Save roster scenario' }).click();
	await expect(page.getByRole('heading', { name: 'Roster revision 3' })).toBeVisible();
	await page.getByRole('link', { name: 'Roster exports' }).click();
	await page.getByText('Custom file-selection test', { exact: true }).click();
	await page.getByRole('button', { name: 'Clear all' }).click();
	await page.getByRole('checkbox', { name: /^orgs.csv/ }).check();
	await page.getByRole('button', { name: 'Create complete Bulk export' }).click();
	await expect(page.getByRole('heading', { name: 'Export preview' })).toBeVisible();
	const rolloverUrl = (await page
		.getByRole('link', { name: 'Download ZIP' })
		.getAttribute('href'))!;
	const rollover = parseRoster(await (await request.get(rolloverUrl)).body());
	expect(rollover.academicSessions).toEqual(expect.arrayContaining(parsed.academicSessions));
	expect(rollover.classes).toEqual(expect.arrayContaining(parsed.classes));
	expect(rollover.enrollments).toEqual(expect.arrayContaining(downloaded.enrollments));
	expect(rollover.users.filter(({ sourcedId }) => sourcedId === returning.sourcedId)).toEqual([
		{ ...returning, grades: ['10'] }
	]);
	expect(rollover.users.find((row) => row.sourcedId === graduate.sourcedId)?.enabledUser).toBe(
		false
	);
	const placedEnrollments = rollover.enrollments.filter(
		({ classSourcedId }) => classSourcedId === placementClassId
	);
	expect(placedEnrollments).toHaveLength(4);
	for (const userSourcedId of [
		returning.sourcedId,
		teacher.userSourcedId,
		transferring.sourcedId,
		rollover.users.at(-1)?.sourcedId
	]) {
		expect(
			placedEnrollments.find((enrollment) => enrollment.userSourcedId === userSourcedId)
		).toMatchObject({ beginDate: '2027-08-01', endDate: '2027-12-20' });
	}
	await page.getByRole('link', { name: 'Roster exports' }).click();
	await page.getByRole('link', { name: 'Dashboard' }).click();
	await page.getByRole('link', { name: 'Staff', exact: true }).click();
	await page.getByLabel('Search staff').fill(teacher.userSourcedId);
	await page.getByRole('button', { name: 'Apply' }).click();
	await page.waitForURL(/q=.+/);
	await page.getByRole('row').nth(1).getByRole('link').first().click();
	const schedule = page.getByRole('region', { name: 'District schedule' });
	await expect(schedule).toContainText('Autumn 2027');
	await expect(page.getByRole('region', { name: 'Enrollment history' })).toContainText(
		'Autumn 2026'
	);
	await page.getByLabel('Revision').selectOption('1');
	await expect(schedule).toContainText('Autumn 2026');
	await expect(page).toHaveURL(new RegExp('record=' + teacher.userSourcedId + '(&|$)'));
	await expect(page.getByRole('region', { name: 'Enrollment history' })).not.toContainText(
		'Autumn 2027'
	);
});

test('selects, previews, and saves an access-only change for multiple users', async ({
	page
}, testInfo) => {
	await page.goto('/districts/new');
	await page.getByLabel('District name').fill('Cedar Valley Schools');
	await page.getByLabel('District abbreviation').fill('cedar');
	await page.getByRole('button', { name: 'Schools', exact: true }).click();
	await page.getByLabel('School name').fill('Cedar Elementary');
	await page.getByLabel('School abbreviation').fill('elementary');
	await page.getByLabel('Students', { exact: true }).fill('60');
	await page.getByRole('button', { name: 'Add school' }).click();
	await page.getByLabel('School name').nth(1).fill('Cedar Middle');
	await page.getByLabel('School abbreviation').nth(1).fill('middle');
	await page.getByRole('button', { name: 'Save district' }).click();
	await page.getByRole('link', { name: 'Cedar Valley Schools 2 schools' }).click();
	await page.getByRole('link', { name: 'Roster exports' }).click();
	await page.getByRole('button', { name: 'Generate baseline' }).click();
	await expect(page.getByText('Roster revision 1 (baseline)')).toBeVisible();
	await page.getByRole('link', { name: 'District settings' }).click();
	await page.getByRole('link', { name: 'Roster changes' }).click();

	await page.getByLabel('Effective date').fill('2026-10-01');
	await page.getByRole('checkbox', { name: 'Access-only change' }).check();
	const previewButton = page.getByRole('button', { name: 'Preview changes' });
	await previewButton.click();
	await expect(page.getByRole('alert')).toHaveText(
		'Select at least one user for the access-only change.'
	);

	const selectUsers = page.getByRole('button', { name: 'Select users' });
	await selectUsers.click();
	const drawer = page.getByRole('dialog', { name: 'Select Users' });
	const search = drawer.getByRole('searchbox', { name: 'Search users' });
	await expect(search).toBeFocused();
	const pages = drawer.getByRole('navigation', { name: 'Roster user pages' });
	await pages.getByRole('button', { name: 'Next' }).click();
	await expect(pages).toContainText('51–');
	await search.fill('not-in-this-roster');
	await search.press('Enter');
	await expect(drawer.getByText('No users match your search.')).toBeVisible();

	const rowFor = (id: string) =>
		drawer.getByRole('row').filter({ has: page.getByRole('cell', { name: id, exact: true }) });
	await search.fill('STUDENT-1');
	const first = rowFor('student-1');
	const firstName = await first.getByRole('rowheader').innerText();
	await search.fill(firstName);
	await first.getByRole('checkbox').check();

	await search.fill('student-2');
	const second = rowFor('student-2');
	await second.getByRole('checkbox').check();
	await expect(drawer.getByRole('status')).toHaveText('2 users selected');

	await search.fill('');
	await drawer.getByRole('checkbox', { name: 'Show selected only' }).check();
	await expect(drawer.getByRole('row')).toHaveCount(3);
	await expect(first.getByRole('checkbox')).toBeChecked();
	await drawer.getByRole('button', { name: 'Apply selection' }).click();
	await expect(drawer).not.toBeVisible();
	await expect(selectUsers).toBeFocused();
	await expect(selectUsers).toHaveAccessibleDescription('2 users selected');

	await page.getByLabel('Access after the change').selectOption({ label: 'Enabled' });
	await previewButton.click();
	await expect(page.getByRole('alert')).toContainText('already has access enabled');
	await expect(selectUsers).toHaveAccessibleDescription('2 users selected');
	await expect(page.getByLabel('Access after the change')).toHaveValue('true');

	await page.getByLabel('Access after the change').selectOption({ label: 'Disabled' });
	await previewButton.click();
	const preview = page.getByRole('region', { name: 'Scenario preview' });
	await expect(preview.getByText('enabledUser', { exact: true })).toHaveCount(2);
	await expect(preview.getByRole('cell', { name: 'Disabled', exact: true })).toHaveCount(2);

	await selectUsers.click();
	await search.fill('student-2');
	await second.getByRole('checkbox').uncheck();
	await search.press('Escape');
	await expect(drawer).not.toBeVisible();
	await expect(preview).toBeVisible();
	await expect(selectUsers).toHaveAccessibleDescription('2 users selected');

	await selectUsers.click();
	await search.fill('student-2');
	await second.getByRole('checkbox').uncheck();
	await drawer.getByRole('button', { name: 'Apply selection' }).click();
	await expect(preview).not.toBeVisible();
	await expect(selectUsers).toHaveAccessibleDescription('1 user selected');

	await selectUsers.click();
	await search.fill('student-2');
	await second.getByRole('checkbox').check();
	await drawer.getByRole('button', { name: 'Apply selection' }).click();
	await previewButton.click();
	await preview.getByRole('button', { name: 'Save roster scenario' }).click();
	await expect(page.getByRole('heading', { name: 'Roster revision 2' })).toBeVisible();
	await expect(page.getByRole('cell', { name: 'Disabled', exact: true })).toHaveCount(2);
	await expect(page.getByText('student-1', { exact: true })).toBeVisible();
	await expect(page.getByText('student-2', { exact: true })).toBeVisible();

	const download = page.waitForEvent('download');
	await page.getByRole('link', { name: 'Download simulation JSON' }).click();
	const path = testInfo.outputPath('simulation.json');
	await (await download).saveAs(path);
	const simulation = JSON.parse(await readFile(path, 'utf8')) as Simulation;
	const replay = runSimulation(simulation);
	if (!replay.valid) throw Error(JSON.stringify(replay.diagnostics));
	expect(replay.data.mismatches).toEqual([]);
	expect(replay.data.steps[0].resolvedOperations).toMatchObject([
		{ users: { resolvedIds: ['student-1', 'student-2'] } }
	]);
	const zip = testInfo.outputPath('final.zip');
	const run = () =>
		spawnSync(
			process.execPath,
			[resolve('../../packages/oneroster-cli/dist/cli.js'), 'replay', path, '--out', zip],
			{ encoding: 'utf8' }
		);
	const cli = run();
	expect(cli.status, cli.stderr || cli.stdout).toBe(0);
	expect(JSON.parse(cli.stdout)).toMatchObject({
		passed: true,
		revisionId: replay.data.final.revisionId,
		steps: [
			{
				summary: replay.data.steps[0].summary,
				resolvedOperations: replay.data.steps[0].resolvedOperations
			}
		]
	});
	simulation.steps[0].expect!['users.csv']!.updated = 3;
	await writeFile(path, JSON.stringify(simulation));
	const failed = run();
	expect(failed.status).toBe(1);
	expect(JSON.parse(failed.stdout)).toMatchObject({
		valid: true,
		passed: false,
		mismatches: [{ code: 'assertion_mismatch' }]
	});
	await page.getByRole('button', { name: 'Create complete Bulk export' }).click();
	const bulk = page.waitForEvent('download');
	await page.getByRole('link', { name: 'Download ZIP' }).click();
	expect(parseRoster(await readFile(zip))).toEqual(
		parseRoster(await readFile(await (await bulk).path()))
	);
	await page.goBack();

	await page.getByRole('link', { name: 'Roster exports' }).click();
	await expect(page.getByLabel('Receiver revision')).toHaveValue('1');
	await page.getByRole('button', { name: 'Create Delta export' }).click();
	await expect(page.getByText('Delta from revision 1 to 2')).toBeVisible();
	const files = page.getByRole('navigation', { name: 'Export files' });
	await expect(files.getByRole('link')).toHaveCount(2);
	await files.getByRole('link', { name: /users.csv/ }).click();
	await expect(page.getByRole('cell', { name: 'active', exact: true })).toHaveCount(2);
});

test('validates and reopens a multi-term calendar', async ({ page, request }) => {
	await page.goto('/districts/new');
	await page.getByLabel('District name').fill('Calendar District');
	await page.getByRole('button', { name: 'Schools', exact: true }).click();
	await page.getByLabel('School name').fill('Calendar School');
	await page.getByRole('button', { name: 'Calendar', exact: true }).click();
	await page.getByRole('button', { name: 'Add term' }).click();
	const second = page.getByRole('group', { name: 'Term 2' });
	await second.getByLabel('Term name').fill('Spring');
	await second.getByLabel('Term start').fill('2027-01-10');
	await second.getByLabel('Term end').fill('2027-06-20');
	await page.getByRole('button', { name: 'Save district' }).click();
	await expect(page.getByRole('alert')).toContainText('Select terms');
	await page.getByLabel('Assign classes to Spring').check();
	await page.getByRole('button', { name: 'Save district' }).click();
	await page.getByRole('link', { name: /Calendar District/ }).click();
	await page.getByRole('link', { name: 'District settings' }).click();
	await page.getByRole('button', { name: 'Calendar', exact: true }).click();
	await expect(page.getByLabel('Assign classes to Spring')).toBeChecked();
	await expect(second.getByLabel('Term start')).toHaveValue('2027-01-10');
	await page.getByRole('button', { name: 'Schools', exact: true }).click();
	await page.getByRole('button', { name: 'School details for Calendar School' }).click();
	for (const index of [6, 5, 4, 3]) {
		await page.getByRole('button', { name: 'Remove course ' + index }).click();
	}
	await page.getByLabel('Class target').fill('5');
	await expect(page.getByLabel('Classes for course 1')).toHaveAttribute('placeholder', '3');
	await expect(page.getByLabel('Classes for course 2')).toHaveAttribute('placeholder', '2');
	await page.getByLabel('Fall Term for course 1').check();
	await page.getByLabel('Classes for course 2').fill('4');
	await expect(page.getByText('7 classes planned')).toBeVisible();
	await page.getByRole('button', { name: 'Save course plan' }).click();
	await expect(page.getByLabel('Classes', { exact: true })).toHaveValue('7');
	await page.getByRole('link', { name: 'Roster exports' }).click();
	await page.getByRole('button', { name: 'Generate baseline' }).click();
	await page.getByRole('button', { name: 'Create complete Bulk export' }).click();
	const zip = await request.get(
		(await page.getByRole('link', { name: 'Download ZIP' }).getAttribute('href'))!
	);
	const { courses, classes, academicSessions } = parseRoster(await zip.body());
	expect(classes).toHaveLength(7);
	const fall = academicSessions.find((row) => row.title === 'Fall Term')!;
	const spring = academicSessions.find((row) => row.title === 'Spring')!;
	for (const row of classes) {
		expect(row.termSourcedIds).toEqual([
			row.courseSourcedId === courses[0].sourcedId ? fall.sourcedId : spring.sourcedId
		]);
	}
});

test('replays a two-school transfer and arrival through TypeScript and the CLI', async ({
	page
}, testInfo) => {
	await page.goto('/districts/new');
	await page.getByLabel('District name').fill('Replay District');
	await page.getByLabel('District abbreviation').fill('rd');
	await page.getByRole('button', { name: 'Schools', exact: true }).click();
	await page.getByRole('button', { name: 'Add school' }).click();
	for (const [i, id] of ['east', 'west'].entries()) {
		await page.getByLabel('School name').nth(i).fill(id);
		await page.getByLabel('School abbreviation').nth(i).fill(id);
		await page.getByLabel('School sourcedId override').nth(i).fill(id);
		await page.getByLabel('Students', { exact: true }).nth(i).fill('1');
	}
	await page.getByRole('button', { name: 'People', exact: true }).click();
	await page.getByLabel('Student email template').fill('{sourcedId}@{schoolAbbreviation}.test');
	await page.getByRole('button', { name: 'Save district' }).click();
	await page.getByRole('link', { name: 'Replay District 2 schools' }).click();
	await page.getByRole('link', { name: 'Roster exports' }).click();
	await page.getByRole('button', { name: 'Generate baseline' }).click();
	await expect(page.getByLabel('Generation timing')).toBeVisible();
	await page.getByRole('link', { name: 'District settings' }).click();
	await page.getByRole('link', { name: 'Roster changes' }).click();

	const save = async (revision: number) => {
		await page.getByRole('button', { name: 'Preview changes' }).click();
		await page.getByRole('button', { name: 'Save roster scenario' }).click();
		await expect(page.getByRole('heading', { name: 'Roster revision ' + revision })).toBeVisible();
	};
	await page.getByLabel('Effective date').fill('2026-10-01');
	await page.getByRole('checkbox', { name: 'School transfer' }).check();
	await page.getByLabel('Student transferring').selectOption('student-1');
	await page.getByLabel('School to leave').selectOption('east');
	await page
		.getByRole('combobox', { name: 'Destination school', exact: true })
		.selectOption('west');
	await page
		.getByRole('group', { name: 'Destination classes (optional)' })
		.getByRole('checkbox')
		.first()
		.check();
	await save(2);
	await page.getByRole('link', { name: 'Dashboard' }).click();
	await expect(page.getByLabel('As of')).toHaveValue('2026-10-01');
	await page.getByLabel('Switch school').selectOption('east');
	await expect(page.getByRole('heading', { name: 'east' })).toBeVisible();
	await page.getByLabel('Revision').selectOption('1');
	await expect(page.getByLabel('As of')).toHaveValue('2026-08-01');
	await expect(page.getByRole('heading', { name: 'east' })).toBeVisible();
	await page.getByRole('link', { name: 'Roster changes' }).click();
	await expect(page.getByRole('heading', { name: 'Roster revision 1' })).toBeVisible();
	await page.getByRole('link', { name: 'Open latest roster revision' }).click();
	await page.getByLabel('Effective date').fill('2026-10-02');
	await page.getByRole('checkbox', { name: 'Student arrivals' }).check();
	await page.getByLabel('Student arrival school').selectOption('west');
	await page.getByLabel('Arrival grade').selectOption('09');
	await page.getByLabel('Student arrival count').fill('1');
	await page.getByLabel('Parents per arriving student').fill('0');
	await save(3);

	const download = page.waitForEvent('download');
	await page.getByRole('link', { name: 'Download simulation JSON' }).click();
	const path = testInfo.outputPath('transfer.json');
	await (await download).saveAs(path);
	const simulation = JSON.parse(await readFile(path, 'utf8')) as Simulation;
	const replay = runSimulation(simulation);
	if (!replay.valid) throw Error(JSON.stringify(replay.diagnostics));
	expect(replay.diagnostics).toEqual([]);
	const { steps, final, mismatches } = replay.data;
	expect(mismatches).toEqual([]);
	expect(steps.map((step) => step.summary)).toEqual(simulation.steps.map((step) => step.expect));
	expect(steps.map((step) => step.summary['users.csv'])).toMatchObject([
		{ updated: 1 },
		{ added: 1 }
	]);
	const zip = testInfo.outputPath('transfer.zip');
	const cli = spawnSync(
		process.execPath,
		[resolve('../../packages/oneroster-cli/dist/cli.js'), 'replay', path, '--out', zip],
		{ encoding: 'utf8' }
	);
	expect(cli.status, cli.stderr || cli.stdout).toBe(0);
	expect(JSON.parse(cli.stdout)).toEqual({
		valid: true,
		passed: true,
		diagnostics: replay.diagnostics,
		mismatches,
		revisionId: final.revisionId,
		steps: steps.map(({ summary, resolvedOperations }) => ({ summary, resolvedOperations }))
	});
	await page.getByRole('button', { name: 'Create complete Bulk export' }).click();
	const bulk = page.waitForEvent('download');
	await page.getByRole('link', { name: 'Download ZIP' }).click();
	const binding = createOneRoster({ version: '1.2' });
	const written = binding.write(final.roster, 'zip');
	if (!written.valid) throw Error(JSON.stringify(written.diagnostics));
	const web = await readFile(await (await bulk).path());
	const parsed = binding.parse(web);
	expect(parsed).toMatchObject({ valid: true, diagnostics: [] });
	expect(binding.parse(written.data)).toEqual(parsed);
	expect(binding.parse(await readFile(zip))).toEqual(parsed);
	const roster = parseRoster(web);
	expect(roster.users.filter((user) => user.sourcedId === 'student-1')).toMatchObject([
		{ email: 'student-1@east.test', primaryOrgSourcedId: 'west' }
	]);
	expect(roster.users.find((user) => user.sourcedId === 'student-3')).toMatchObject({
		email: 'student-3@west.test',
		primaryOrgSourcedId: 'west'
	});
	expect(roster.enrollments.filter((row) => row.userSourcedId === 'student-1')).toEqual(
		expect.arrayContaining([
			expect.objectContaining({ schoolSourcedId: 'east', endDate: '2026-10-01' }),
			expect.objectContaining({ schoolSourcedId: 'west', beginDate: '2026-10-01' })
		])
	);
});

test('previews, saves and exports section capacity settings', async ({ page, request }) => {
	await page.goto('/districts/new');
	await page.getByLabel('District name').fill('Seat Planning Schools');
	await page.getByRole('button', { name: 'Schools', exact: true }).click();
	await page.getByLabel('Teachers', { exact: true }).fill('1');
	await page.getByLabel('School name').fill('Harbor High');
	await page.getByLabel('Students', { exact: true }).fill('11');
	await page.getByRole('button', { name: 'School details for Harbor High' }).click();
	for (const i of [6, 5, 4, 3, 2]) {
		await page.getByRole('button', { name: 'Remove course ' + i }).click();
	}
	await page.getByLabel('Course title 1', { exact: true }).fill('Local History');
	await page.getByLabel('Class target').fill('3');
	await page.getByLabel('Courses per student').fill('1');
	await page.getByLabel('Maximum class size').fill('3');
	await page.getByRole('button', { name: 'Save course plan' }).click();
	await expect(page.getByRole('alert')).toContainText(
		'Local History needs 11 seats but has 9, short by 2.'
	);
	const policy = page.getByLabel('When classes fill up');
	for (const option of ['skip', 'overfill']) {
		await policy.selectOption(option);
		await expect(page.getByText('3 classes planned')).toBeVisible();
	}
	await policy.selectOption('add-sections');
	await expect(page.getByText('4 classes planned')).toBeVisible();
	await page.getByLabel('Maximum classes per teacher').fill('2');
	const staffing = page.getByLabel('When teachers reach capacity');
	await staffing.selectOption('add-teachers');
	await page.getByLabel('Periods per day').fill('2');
	await page.getByLabel('When student schedules conflict').selectOption('error');
	await expect(page.getByText('2 teachers planned')).toBeVisible();
	await page.getByRole('button', { name: 'Save course plan' }).click();
	await expect(page.getByLabel('Classes', { exact: true })).toHaveValue('4');
	await page.getByRole('button', { name: 'Schools', exact: true }).click();
	await page.getByRole('button', { name: 'School details for Harbor High' }).click();
	await expect(policy).toHaveValue('add-sections');
	await page.reload();
	await expect(staffing).toHaveValue('add-teachers');
	await expect(page.getByLabel('Periods per day')).toHaveValue('2');
	await expect(page.getByLabel('When student schedules conflict')).toHaveValue('error');
	await expect(page.getByLabel('Maximum classes per teacher')).toHaveValue('2');
	await expect(policy).toHaveValue('add-sections');
	await expect(page.getByLabel('Maximum class size')).toHaveValue('3');
	await expect(page.getByLabel('Courses per student')).toHaveValue('1');
	await page.getByRole('link', { name: 'District settings' }).click();
	await page.getByRole('link', { name: 'Roster exports' }).click();
	await page.getByRole('button', { name: 'Generate baseline' }).click();
	await page.getByRole('button', { name: 'Create complete Bulk export' }).click();
	const zip = await request.get(
		(await page.getByRole('link', { name: 'Download ZIP' }).getAttribute('href'))!
	);
	const { classes, enrollments } = parseRoster(await zip.body());
	const teachers = enrollments.filter((row) => row.role === 'teacher');
	expect(
		[...new Set(teachers.map((e) => e.userSourcedId))].map(
			(id) => teachers.filter((e) => e.userSourcedId === id).length
		)
	).toEqual([2, 2]);
	const students = enrollments.filter((row) => row.role === 'student');
	expect(new Set(students.map((row) => row.userSourcedId)).size).toBe(11);
	expect(
		classes.map((c) => students.filter((e) => e.classSourcedId === c.sourcedId).length)
	).toEqual([3, 3, 3, 2]);
});

test('browses a saved district and both schools without publishing', async ({ page }) => {
	await page.goto('/districts/new');
	await page.getByLabel('District name').fill('Summit District');
	await page.getByRole('button', { name: 'Schools', exact: true }).click();
	await page.getByRole('button', { name: 'Add school' }).click();
	for (const [index, name] of ['North', 'South'].entries()) {
		await page.getByLabel('School name').nth(index).fill(name);
		await page.getByLabel('Students', { exact: true }).nth(index).fill('2');
	}
	await page.getByRole('button', { name: 'Save district' }).click();
	await page.getByRole('link', { name: /Summit District/ }).click();
	await page.waitForURL('**/districts/*');
	const district = page.url();
	await expect(page.getByRole('heading', { name: 'Summit District' })).toBeVisible();
	await page.getByRole('link', { name: 'Generate baseline' }).click();
	await page.getByRole('button', { name: 'Generate baseline' }).click();
	await expect(page.getByText('Roster revision 1 (baseline)')).toBeVisible();
	await page.goto(district);
	await expect(page.getByLabel('As of')).toHaveValue('2026-08-01');
	await page.getByRole('link', { name: 'North' }).click();
	await expect(page.getByRole('heading', { name: 'North' })).toBeVisible();
	await page.getByLabel('As of').fill('2026-09-05');
	await page.getByLabel('Switch school').selectOption({ label: 'South' });
	await expect(page.getByRole('heading', { name: 'South' })).toBeVisible();
	await page.reload();
	await expect(page.getByLabel('As of')).toHaveValue('2026-09-05');
	await page.getByRole('link', { name: 'Families' }).click();
	await page.getByLabel('Find a family').fill('no-match');
	await page.getByRole('button', { name: 'Search' }).click();
	await expect(page.getByRole('heading', { name: '0 families found' })).toBeVisible();
	await page.getByRole('link', { name: 'Dashboard' }).click();
	await expect(page.getByRole('heading', { name: 'South' })).toBeVisible();
	await expect(page.getByLabel('As of')).toHaveValue('2026-09-05');
	await page.getByRole('link', { name: 'District settings' }).click();
	await expect(page.getByLabel('District name')).toHaveValue('Summit District');
	await page.getByRole('link', { name: 'Roster changes' }).click();
	await expect(page.getByRole('heading', { name: 'Roster revision 1' })).toBeVisible();
	await page.getByRole('link', { name: 'Roster exports' }).click();
	await expect(page.getByRole('link', { name: 'Download ZIP' })).toHaveCount(0);
});

test('previews the district across steps and reveals invalid fields', async ({ page }) => {
	await page.setViewportSize({ width: 789, height: 985 });
	await page.goto('/districts/new');
	const preview = page.getByRole('complementary', { name: 'District preview' });
	await page.getByLabel('District name').fill('Oak Hills');
	await expect(preview).toContainText('Oak Hills');
	await expect(page.getByLabel('School name')).toBeHidden();
	await page.getByRole('button', { name: 'Next' }).click();
	await page.getByLabel('Term name').fill('Fall semester');
	await expect(preview).toContainText('Fall semester');
	await page.getByRole('button', { name: 'Families', exact: true }).click();
	await page.getByLabel('Family preset').selectOption('complex');
	await expect(preview).toContainText('complex families');
	await page.getByRole('button', { name: 'Save district' }).click();
	await expect(page.getByLabel('School name')).toBeFocused();
	await page.getByLabel('School name').fill('Oak High');
	await page.getByLabel('Students', { exact: true }).fill('123');
	await expect(preview).toContainText('123 students');
	await page.getByRole('button', { name: 'Back' }).click();
	await expect(page.getByLabel('Term name')).toHaveValue('Fall semester');
});
