import { groupAssignments, type TeachingAssignment } from "./responsibilities.js";
import { teacherLinks } from "./sharing.js";
import { explicitFamilies } from "./explicit.js";
import { assignmentKey, familyDefaults, type Family } from "./families.js";
import { assignSurnames, groupStudents } from "./grouping.js";
import { familyComposer } from "./composition.js";
import type { SchoolSchedule } from "./timetable.js";
import type { GenerationOptions } from "./generate.js";
import type { IdAllocator, IdKind } from "./identity.js";
import type { ResolvedDistrictConfig, SchoolConfig } from "./config.js";
import { Faker, en } from "@faker-js/faker";
import type { AuthoredFileSet } from "@nicelion/oneroster";

type Row<F extends keyof AuthoredFileSet["files"]> = NonNullable<AuthoredFileSet["files"][F]>["rows"][number];
type AcademicSessionRow = Row<"academicSessions.csv">;
type OrgRow = Row<"orgs.csv">;
type UserRow = Row<"users.csv">;
type RoleRow = Row<"roles.csv">;
type CourseRow = Row<"courses.csv">;
type ClassRow = Row<"classes.csv">;
type EnrollmentRow = Row<"enrollments.csv">;

type GeneratedKind = "academicSessions" | "orgs" | "users" | "roles" | "courses" | "classes" | "enrollments";

/**
 * Selector for one of the seven files produced by the synthetic roster generator.
 *
 * Use `academicSessions`, `orgs`, `users`, `roles`, `courses`, `classes`, or `enrollments`
 * with or without the `.csv` suffix. Selection preserves generated IDs but does
 * not automatically include related files. A partial bulk roster may fail validation.
 */
export type GeneratedDataFile = GeneratedKind | `${GeneratedKind}.csv`;

interface IdPrefixes {
  district: string;
  school: string;
  student: string;
  teacher: string;
  admin: string;
  parent: string;
  course: string;
  class: string;
  enrollment: string;
  role: string;
  schoolYear: string;
  term: string;
}

type RowStatus = "active" | undefined;

interface GeneratedSchool {
  sourcedId: string;
  students: UserRow[];
  teachers: UserRow[];
}

export const defaultPrefixes: IdPrefixes = {
  district: "district",
  school: "school",
  student: "student",
  teacher: "teacher",
  admin: "admin",
  parent: "parent",
  course: "course",
  class: "class",
  enrollment: "enrollment",
  role: "role",
  schoolYear: "schoolYear",
  term: "term"
};

type Override = NonNullable<NonNullable<SchoolConfig["overrides"]>["students"]>[number];
export type UserAddress = (schoolIndex: number, role: string, firstName: string, lastName: string, sourcedId: string, override?: Override) => Pick<UserRow, "username" | "email">;

export interface BaselineObserver {
  ready(files: AuthoredFileSet["files"]): void;
  sectionRows(file: "classes.csv" | "courses.csv" | "enrollments.csv", rows: (ClassRow | CourseRow | EnrollmentRow)[]): void;
  validate(): void;
}

export function buildRoster(plan: ResolvedDistrictConfig, schedules: SchoolSchedule[], options: GenerationOptions, ids: IdAllocator,
  path: string, address: UserAddress, families: Family[], observer?: BaselineObserver): AuthoredFileSet {
  const prefixes = { ...defaultPrefixes, ...plan.idPrefixes };
  const { mode = "bulk" } = options;
  const { seed, calendar: { year: schoolYear, terms } } = plan;
  const now = "2026-01-01T00:00:00.000Z";
  const status: RowStatus = mode === "bulk" ? undefined : "active";
  const dateLastModified = mode === "bulk" ? undefined : now;

  const faker = new Faker({ locale: [en], seed });

  // Keep names independent of school naming and the number of family contacts.
  const streams = { studentNames: 10, staffNames: 11, parentNames: 12, grouping: 13, surnames: 14, composition: 20, overlap: 21, staff: 22 };
  function nameStream(stream: number, ...scope: number[]) {
    const source = new Faker({ locale: [en] });
    const names = stream === streams.studentNames || stream === streams.staffNames ||
      stream === streams.parentNames || stream === streams.surnames;
    source.seed([names ? plan.seeds?.names ?? seed : seed, stream, ...scope]);
    return source;
  }
  const studentNames = nameStream(streams.studentNames);
  const staffNames = nameStream(streams.staffNames);
  const parentNames = nameStream(streams.parentNames);

  function allocate(kind: IdKind, fallback: string, schoolIndex?: number) {
    const school = schoolIndex === undefined ? undefined : plan.schools[schoolIndex];
    const scope = school?.idFormats?.[kind] && school.idFormats[kind] !== plan.idFormats?.[kind]
      ? `schools[${schoolIndex}].` : "";
    return ids.allocate(kind, fallback, {
      seed, year: schoolYear, idFormats: school?.idFormats ?? plan.idFormats,
      districtAbbreviation: plan.district?.abbreviation,
      schoolAbbreviation: school?.abbreviation,
      path: path + scope + "idFormats." + kind
    });
  }
  const schoolYearId = allocate("schoolYear", `${prefixes.schoolYear}-${schoolYear}`);
  const termIds = new Map(terms.map(({ title }, index) =>
    [title, allocate("term", `${prefixes.term}-${schoolYear}-${index === 0 ? "fall" : index + 1}`)]
  ));
  const academicSessions: AcademicSessionRow[] = [
    {
      sourcedId: schoolYearId,
      status,
      dateLastModified,
      title: plan.calendar.title,
      type: "schoolYear",
      startDate: plan.calendar.startDate,
      endDate: plan.calendar.endDate,
      schoolYear
    },
    ...terms.map((term): AcademicSessionRow => ({
      title: term.title, startDate: term.startDate, endDate: term.endDate,
      sourcedId: termIds.get(term.title)!,
      status,
      dateLastModified,
      type: term.type ?? "term",
      parentSourcedId: term.parent ? termIds.get(term.parent)! : schoolYearId,
      schoolYear
    }))
  ];

  const orgs: OrgRow[] = [];
  const users: UserRow[] = [];
  const roles: RoleRow[] = [];
  const courses: CourseRow[] = [];
  const classes: ClassRow[] = [];
  const enrollments: EnrollmentRow[] = [];
  const schools: GeneratedSchool[] = [];

  const districtId = plan.district?.sourcedId ?? allocate("district", prefixes.district + "-1");
  orgs.push({
    sourcedId: districtId, status, dateLastModified, type: "district", identifier: "D-001",
    name: plan.district?.name ?? `${faker.location.city()} Unified District`
  });

  for (const [schoolIndex, school] of plan.schools.entries()) {
    const schoolOrdinal = schoolIndex + 1;
    const schoolId = school.sourcedId ?? allocate("school", `${prefixes.school}-${schoolOrdinal}`, schoolIndex);
    const schoolName = school.name ?? `${faker.location.street()} School`;
    schools.push({ sourcedId: schoolId, students: [], teachers: [] });
    orgs.push({
      sourcedId: schoolId,
      status,
      dateLastModified,
      name: schoolName,
      type: "school",
      identifier: `S-${schoolOrdinal.toString().padStart(3, "0")}`,
      parentSourcedId: districtId
    });
  }

  // Reserve output positions for the legacy parent-first CSV ordering, but
  // let students and staff claim shared ID sequences and address suffixes first.
  const addParents: (() => void)[] = [];
  const reservedNames = new Set<string>();
  const pendingAddresses: (() => void)[] = [];
  let nextRow = 0;
  let studentOrdinal = 0;
  let parentOrdinal = 0;
  let teacherOrdinal = 0;
  let adminOrdinal = 0;
  let courseOrdinal = 0;
  let classOrdinal = 0;

  const links = teacherLinks(plan, plan.schools);
  // Global ordinals keep sourcedIds unique even when each school has custom counts.
  for (const [schoolIndex, school] of schools.entries()) {
    const roleId = (userId: string) => allocate("role", `${prefixes.role}-${userId}`, schoolIndex);

    const { overrides, grades, population, counts } = plan.schools[schoolIndex]!;
    const scope = plan.nameScope === "school" ? plan.schools[schoolIndex]!.settingsId ?? schoolIndex : undefined;
    const studentsSource = scope === undefined ? studentNames : nameStream(streams.studentNames, scope);
    const staffSource = scope === undefined ? staffNames : nameStream(streams.staffNames, scope);
    const parentsSource = scope === undefined ? parentNames : nameStream(streams.parentNames, scope);
    const indexed = (items?: Override[]) => new Map(items?.map(item => [item.index, item]));
    const students = indexed(overrides?.students);
    const parents = indexed(overrides?.parents);
    const teachers = indexed(overrides?.teachers);
    const admins = indexed(overrides?.admins);
    function add(id: string, role: RoleRow["role"], override?: Override, agentSourcedIds: string[] = [], grade = "", row = nextRow++) {
      const names = role === "student" ? studentsSource : role === "parent" ? parentsSource : staffSource;
      if (role !== "student" || override?.familyName) reservedNames.add(id);
      const user = createUser(names, {
        pendingAddresses: role === "student" && plan.families?.mode === "realistic" ? pendingAddresses : undefined,
        id, schoolIndex, role, address, orgId: school.sourcedId,
        status, dateLastModified, grade: override?.grade ?? grade, agentSourcedIds, override
      });
      users[row] = user;
      roles[row] = createRole(id, role, school.sourcedId, status, dateLastModified, roleId);
      return user;
    }
    let parentIndex = 0;
    for (let i = 0; i < counts.students; i++) {
      studentOrdinal++;
      const override = students.get(i);
      const id = override?.sourcedId ?? allocate("student", `${prefixes.student}-${studentOrdinal}`, schoolIndex);
      const links: string[] = [];
      if (plan.families?.mode === "fixed" && counts.parentsPerStudent) {
        const start = nextRow;
        nextRow += counts.parentsPerStudent;
        addParents.push(() => {
          for (let j = 0; j < counts.parentsPerStudent; j++) {
            parentOrdinal++;
            const parent = parents.get(parentIndex++);
            const parentId = parent?.sourcedId ?? allocate("parent", `${prefixes.parent}-${parentOrdinal}`, schoolIndex);
            links.push(parentId);
            add(parentId, "parent", parent, [id], "", start + j);
          }
        });
      }
      school.students.push(add(id, "student", override, links, population?.studentGrades[i] ?? grades[i % grades.length] ?? "09"));
    }
    for (let i = 0; i < counts.teachers; i++) {
      if (links.some(link => link.host === schoolIndex && link.slot === i)) continue;
      teacherOrdinal++;
      const teacher = teachers.get(i);
      const id = teacher?.sourcedId ?? allocate("teacher", `${prefixes.teacher}-${teacherOrdinal}`, schoolIndex);
      school.teachers[i] = add(id, "teacher", teacher);
    }
    for (let i = 0; i < counts.admins; i++) {
      adminOrdinal++;
      const admin = admins.get(i);
      const id = admin?.sourcedId ?? allocate("admin", `${prefixes.admin}-${adminOrdinal}`, schoolIndex);
      add(id, "siteAdministrator", admin);
    }

  }

  // Resolve district identities before materializing either school's sections.
  for (const { home, teacher, host, slot } of links) {
    const school = schools[host]!;
    const user = schools[home]!.teachers[teacher]!;
    school.teachers[slot] = user;
    roles.push(createRole(user.sourcedId, "teacher", school.sourcedId, status, dateLastModified,
      id => allocate("role", `${prefixes.role}-${id}-${school.sourcedId}`, host)));
  }

  const visitors = schools.map((): UserRow[] => []);
  const byId = new Map(plan.schools.map((s, i) => [s.settingsId, i]));
  for (const visit of plan.visitingStudents ?? []) {
    const host = byId.get(visit.hostSchoolSettingsId)!;
    const user = schools[byId.get(visit.schoolSettingsId)!]!.students[visit.index]!;
    visitors[host]!.push(user);
    const org = schools[host]!.sourcedId;
    roles.push(createRole(user.sourcedId, "student", org, status, dateLastModified,
      id => allocate("role", `${prefixes.role}-${id}-${org}`, host)));
  }

  for (const populate of addParents) populate();

  if (plan.families?.mode === "realistic") {
    const positions = schools.flatMap((school, schoolIndex) => school.students.map(user => ({
      studentId: user.sourcedId, schoolIndex, grade: user.grades![0]!
    })));
    const people = new Map(users.map(user => [user.sourcedId, user]));
    function allocateAdult(schoolIndex: number, override?: Override) {
      const id = override?.sourcedId ?? allocate("parent", `${prefixes.parent}-${++parentOrdinal}`, schoolIndex);
      const user = createUser(parentNames, { pendingAddresses, override,
        id, schoolIndex, role: "parent", address, orgId: schools[schoolIndex]!.sourcedId,
        status, dateLastModified, grade: "", agentSourcedIds: []
      });
      if (override?.familyName) reservedNames.add(id);
      users.push(user);
      people.set(id, user);
      return id;
    }
    const surnameSource = nameStream(streams.surnames);
    const assigned = new Set<string>();
    const staff = roles.filter(row => row.role === "teacher" || row.role === "siteAdministrator");
    const primary = new Set(staff
      .map(row => JSON.stringify([row.userSourcedId, row.orgSourcedId])));
    const schoolByStudent = new Map(positions.map(student => [student.studentId, student.schoolIndex]));
    const districtFamilies = explicitFamilies(plan.families);
    const reserved = new Set(districtFamilies.flatMap(family => family.studentIds));
    const familyIds = new Set(districtFamilies.map(family => family.id));
    for (const fixture of plan.families.explicit ?? []) {
      for (const adult of fixture.adults) {
        if ("ref" in adult) continue;
        const child = fixture.relationships.find(link => link.adultId === adult.sourcedId)?.studentId;
        allocateAdult(child ? schoolByStudent.get(child)! : fixture.students[0]!.schoolIndex, { ...adult, index: 0 });
      }
    }
    // Sample once per staff member. Reserved contacts keep only their explicit links.
    const reservedAdults = new Set(districtFamilies.flatMap(family => family.adultIds));
    const sample = nameStream(streams.staff);
    const candidates = sample.helpers.shuffle([...new Set(staff.map(row => row.userSourcedId))]
      .filter(id => !reservedAdults.has(id) && sample.datatype.boolean(plan.families!.staffParents ?? familyDefaults.staffParents)));
    const composeFamily = familyComposer(allocateAdult, plan.families, nameStream(streams.composition), nameStream(streams.overlap), candidates);
    const remaining = positions.filter(position => !reserved.has(position.studentId));
    let ordinal = 0;
    for (const { group, deviations } of groupStudents(remaining, plan.families, nameStream(streams.grouping))) {
      do { ordinal++; } while (familyIds.has(`family-${ordinal}`));
      const family = composeFamily(`family-${ordinal}`, group);
      if (deviations.length) family.deviations = [...family.deviations ?? [], ...deviations];
      districtFamilies.push(family);
    }
    for (const family of districtFamilies) {
      assignSurnames(family, people, reservedNames, plan.families, surnameSource);
      families.push(family);
      for (const { studentId, adultId, role } of family.relationships) {
        people.get(studentId)!.agentSourcedIds!.push(adultId);
        people.get(adultId)!.agentSourcedIds!.push(studentId);
        const schoolIndex = schoolByStudent.get(studentId)!;
        const orgId = schools[schoolIndex]!.sourcedId;
        const key = assignmentKey({ adultId, school: orgId, role: role! });
        if (assigned.has(key)) continue;
        assigned.add(key);
        const assignment = JSON.stringify([adultId, orgId]);
        const row = createRole(adultId, role!, orgId, status, dateLastModified,
          () => allocate("role", `${prefixes.role}-${adultId}-${orgId}-${role}`, schoolIndex));
        if (primary.has(assignment)) row.roleType = "secondary";
        primary.add(assignment);
        roles.push(row);
      }
    }
  }

  for (const resolve of pendingAddresses) resolve();

  // Select only after generation so partial Deltas keep the full roster's IDs.
  const files: AuthoredFileSet["files"] = {
    "academicSessions.csv": { mode, rows: academicSessions },
    "orgs.csv": { mode, rows: orgs },
    "courses.csv": { mode, rows: courses },
    "classes.csv": { mode, rows: classes },
    "users.csv": { mode, rows: users },
    "roles.csv": { mode, rows: roles },
    "enrollments.csv": { mode, rows: enrollments }
  };
  observer?.ready(files);

  for (const [schoolIndex, school] of schools.entries()) {
    const schoolOrdinal = schoolIndex + 1;
    const { grades, courses: plannedCourses } = plan.schools[schoolIndex]!;
    const schedule = schedules[schoolIndex]!;
    const teams = groupAssignments(plan.schools[schoolIndex]!);
    const allocations = plannedCourses.map(({ title, subjects, scedCode, grades: courseGrades, terms: choices }, courseIndex) => {
      courseOrdinal += 1;
      const courseId = allocate("course", `${prefixes.course}-${schoolOrdinal}-${courseIndex + 1}`, schoolIndex);
      const course: CourseRow = {
        sourcedId: courseId,
        status,
        dateLastModified,
        schoolYearSourcedId: schoolYearId,
        title,
        courseCode: scedCode ?? `C-${courseOrdinal.toString().padStart(3, "0")}`,
        grades: courseGrades ?? grades,
        orgSourcedId: school.sourcedId,
        subjects: [...subjects],
        subjectCodes: scedCode ? [scedCode.slice(0, 2)] : subjects.map((_, index) => `SUB-${courseOrdinal}-${index + 1}`)
      };
      courses.push(course);
      observer?.sectionRows("courses.csv", courses);
      return {
        course, periods: plannedCourses[courseIndex]!.sectionPeriods ?? schedule.periods[courseIndex]!, members: schedule.students[courseIndex]!,
        teams: teams[courseIndex]!, teachers: schedule.teachers[courseIndex]!, termIds: choices?.map(title => termIds.get(title)!) ?? []
      };
    });

    let classIndex = 0;
    for (const { course, termIds, members, team, teacherIndex, period } of coursesForClasses(allocations)) {
      classOrdinal += 1;
      const classId = allocate("class", `${prefixes.class}-${schoolOrdinal}-${classIndex + 1}`, schoolIndex);
      const classRow: ClassRow = {
        sourcedId: classId,
        status,
        dateLastModified,
        title: `${course.title} ${classIndex + 1}`,
        grades: course.grades,
        courseSourcedId: course.sourcedId,
        classCode: `CLS-${classOrdinal.toString().padStart(4, "0")}`,
        classType: "scheduled",
        location: `Room ${100 + classIndex}`,
        schoolSourcedId: school.sourcedId,
        termSourcedIds: [...termIds],
        subjects: course.subjects,
        subjectCodes: course.subjectCodes,
        ...(period !== undefined && { periods: [String(period)] })
      };
      classes.push(classRow);
      observer?.sectionRows("classes.csv", classes);

      const responsibilities = team ?? (teacherIndex === undefined ? [] : [
        { teacherIndex, responsibility: "lead", beginDate: undefined, endDate: undefined }
      ]);
      const enrolled = new Set<number>();
      for (const assignment of responsibilities) {
        const { teacherIndex, responsibility, beginDate, endDate } = assignment;
        const teacher = school.teachers[teacherIndex]!;
        const suffix = enrolled.has(teacherIndex) ? "-" + (beginDate ?? endDate) : "";
        enrolled.add(teacherIndex);
        enrollments.push({
          ...createEnrollment(
            allocate("enrollment", `${prefixes.enrollment}-${classId}-${teacher.sourcedId}${suffix}`, schoolIndex),
            classId, school.sourcedId, teacher.sourcedId, "teacher", responsibility === "lead", status, dateLastModified
          ),
          ...(beginDate && { beginDate }), ...(endDate && { endDate })
        });
        observer?.sectionRows("enrollments.csv", enrollments);
      }

      for (const index of members) {
        const student = school.students[index] ?? visitors[schoolIndex]![index - school.students.length]!;
        enrollments.push(
          createEnrollment(
            allocate("enrollment", `${prefixes.enrollment}-${classId}-${student.sourcedId}`, schoolIndex),
            classId,
            school.sourcedId,
            student.sourcedId,
            "student",
            undefined,
            status,
            dateLastModified
          )
        );
        observer?.sectionRows("enrollments.csv", enrollments);
      }
      classIndex += 1;
    }
  }

  return {
    manifest: { "source.systemName": plan.systemName, "source.systemCode": plan.systemCode },
    files: Object.fromEntries(
      Object.entries(files).filter(
        ([, file]) => file.rows.length
      )
    )
  };
}

// Visit each course in order until its resolved allocation is exhausted.
function* coursesForClasses(allocations: {
  teams: Map<number, TeachingAssignment[]>;
  course: CourseRow; members: number[][]; termIds: string[]; periods: number[] | string[]; teachers: (number | undefined)[];
}[]) {
  let remaining = allocations;
  for (let section = 0; remaining.length; section++) {
    remaining = remaining.filter(({ members }) => section < members.length);
    for (const { course, members, termIds, periods, teachers, teams } of remaining) {
      yield { course, team: teams.get(section), members: members[section]!, termIds, period: periods[section]!, teacherIndex: teachers[section] };
    }
  }
}

export function createUser(faker: Faker, input: {
  schoolIndex: number;
  override?: Override;
  role: string;
  address: UserAddress;
  pendingAddresses?: (() => void)[];
  id: string;
  orgId: string;
  status: RowStatus;
  dateLastModified: string | undefined;
  grade: string;
  agentSourcedIds: string[];
}): UserRow {
  // Always consume both draws so overrides leave neighboring names unchanged.
  const first = faker.person.firstName();
  const last = faker.person.lastName();
  const givenName = input.override?.givenName ?? first;
  const familyName = input.override?.familyName ?? last;
  const user: UserRow = {
    sourcedId: input.id,
    status: input.status,
    dateLastModified: input.dateLastModified,
    enabledUser: true,
    primaryOrgSourcedId: input.orgId,
    username: "",
    userIds: [],
    givenName,
    familyName,
    identifier: input.id,
    agentSourcedIds: input.agentSourcedIds,
    grades: input.grade ? [input.grade] : []
  };
  const resolve = () => Object.assign(user, input.address(input.schoolIndex, input.role,
    user.givenName, user.familyName, input.id, input.override));
  if (input.pendingAddresses) input.pendingAddresses.push(resolve);
  else resolve();
  return user;
}

export function createRole(
  userSourcedId: string,
  role: RoleRow["role"],
  orgSourcedId: string,
  status: RowStatus,
  dateLastModified: string | undefined,
  roleId: (userId: string) => string
): RoleRow {
  return {
    sourcedId: roleId(userSourcedId),
    status,
    dateLastModified,
    userSourcedId,
    roleType: "primary",
    role,
    orgSourcedId
  };
}

export function createEnrollment(
  sourcedId: string,
  classSourcedId: string,
  schoolSourcedId: string,
  userSourcedId: string,
  role: EnrollmentRow["role"],
  primary: EnrollmentRow["primary"],
  status: RowStatus,
  dateLastModified: string | undefined
): EnrollmentRow {
  return {
    sourcedId,
    status,
    dateLastModified,
    classSourcedId,
    schoolSourcedId,
    userSourcedId,
    role,
    primary
  };
}
