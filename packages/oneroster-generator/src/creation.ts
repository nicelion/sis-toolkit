import { writeFamilyMetadata } from "./family-exchange.js";
import { familyArrivals } from "./family-arrivals.js";
import type { Family } from "./families.js";
import { ensureFamilyRole } from "./family-roles.js";
import { activeOn, classTerms, classTermEndOn } from "./assignments.js";
import type { TemporaryReference } from "./references.js";
import { appendEntity, type EntityOperation } from "./entities.js";
import { Faker, en } from "@faker-js/faker";
import { createOneRoster, type AuthoredFileSet } from "@nicelion/oneroster";
import { z } from "zod";
import { AddressRegistry } from "./addresses.js";
import { checkOverrides, invalidConfig, personOverride, studentOverride, type GeneratorDiagnostic, type ResolvedDistrictConfig, type Result } from "./config.js";
import { createEnrollment, createRole, createUser, defaultPrefixes } from "./engine.js";
import { userAddress } from "./generate.js";
import { identitySpaces, IdAllocator, IdError, type IdKind, type IdReservations } from "./identity.js";

/** Existing bulk records and their effective settings. Pass historical reservations to retain retired IDs. */
export interface CreationContext {
  /** Primary family memberships, when known. */
  families?: Family[];
  /** Complete bulk file set. */
  roster: AuthoredFileSet;
  /** School settings keyed by sourcedId. */
  settings: ResolvedDistrictConfig;
  /** IDs already issued along this branch. */
  reservations?: IdReservations;
}

/** Updated roster and all IDs reserved after creation. */
export type CreatedRecords = CreationContext & {
  /** Includes IDs allocated by this operation. */
  reservations: IdReservations;
};

const id = z.string().min(1);
const batch = z.strictObject({
  kind: z.literal("arrival"), school: id, count: z.int().positive(),
  overrides: z.array(personOverride).optional()
});
const classIds = z.array(id).optional();
const familyChoice = z.union([
  z.strictObject({
    /** Join the named primary family. */
    strategy: z.literal("existing"),
    /** Existing district family ID. */
    familyId: id
  }),
  z.strictObject({
    /** Sample a placement or always create a family. */
    strategy: z.enum(["automatic", "new"])
  })
]);
const students = batch.extend({
  group: z.literal("student"), overrides: z.array(studentOverride).optional(),
  family: familyChoice.optional(), grade: id.optional(), parentsPerStudent: z.int().nonnegative().optional(), classIds
});
const parents = batch.extend({ group: z.literal("parent"), studentIds: z.array(id).min(1) });
const staff = batch.extend({
  group: z.literal("staff"), classIds,
  role: z.enum(["teacher", "aide", "proctor", "counselor", "districtAdministrator",
    "principal", "siteAdministrator", "systemAdministrator"])
});
/** Enrollment role for each staff role. Counselors have no class assignment. */
export const enrollmentRoles = Object.freeze({
  /** Teaching assignment. */
  teacher: "teacher",
  /** Aide extension role. */
  aide: "ext:aide",
  /** Proctor assignment. */
  proctor: "proctor",
  /** No enrollment for this staff role. */
  counselor: undefined,
  /** School administrative assignment. */
  siteAdministrator: "administrator",
  /** System administrative assignment. */
  systemAdministrator: "administrator",
  /** School leadership assignment. */
  principal: "administrator",
  /** District administrative assignment. */
  districtAdministrator: "administrator"
} as const);
export const arrival = z.discriminatedUnion("group", [students, parents, staff]);

/** Values for one position within a batch. */
export interface PersonOverride {
  /** Zero-based position. */
  index: number;
  /** Fixed user identifier. */
  sourcedId?: string;
  /** Given name. */
  givenName?: string;
  /** Family name. */
  familyName?: string;
  /** Exact email address. */
  email?: string;
  /** Exact sign-in name. */
  username?: string;
}

/** Student-specific values. */
export interface StudentOverride extends PersonOverride {
  /** One grade offered at the selected school. */
  grade?: string;
}

/** Shared batch settings for all arrival groups. */
export interface ArrivalInput {
  /** Existing school sourcedId or a temporary school name in a scenario. */
  school: string | TemporaryReference;
  /** Number of people, including any positions with overrides. */
  count: number;
  /** Values to preserve at selected positions. */
  overrides?: PersonOverride[];
}

/** Student count, school, optional class and parent choices and indexed values. */
export interface StudentInput extends ArrivalInput {
  /** Include individual grade choices. */
  overrides?: StudentOverride[];
  /** Default grade. Omit to cycle through school grades. */
  grade?: string;
  /** In realistic mode, choose a primary family per arrival. Defaults to automatic. */
  family?: z.infer<typeof familyChoice>;
  /** Fixed new parent count per student. Omit when selecting a family. */
  parentsPerStudent?: number;
  /** Existing classes at the school. Omit for no enrollments. */
  classIds?: string[];
}

/** Link each new parent to existing students. */
export interface ParentInput extends ArrivalInput {
  /** Existing students in this school. */
  studentIds: string[];
}

/** Staff role and optional classes. */
export interface StaffInput extends ArrivalInput {
  /** Primary school assignment. */
  role: keyof typeof enrollmentRoles;
  /** Existing classes at the school. Omit for no enrollments. */
  classIds?: string[];
}

/** Serializable student request. */
export type StudentArrival = StudentInput & {
  /** Create people. */
  kind: "arrival";
  /** Student group. */
  group: "student";
};
/** Serializable parent request. */
export type ParentArrival = ParentInput & {
  /** Create people. */
  kind: "arrival";
  /** Parent group. */
  group: "parent";
};
/** Serializable staff request. */
export type StaffArrival = StaffInput & {
  /** Create people. */
  kind: "arrival";
  /** Staff group. */
  group: "staff";
};
/** Serializable request for new people and their assignments. */
export type CreationOperation = StudentArrival | ParentArrival | StaffArrival;

/** Build a student arrival. Overrides use zero-based positions in this request. */
export function generateStudents(input: StudentInput): StudentArrival {
  return { ...input, kind: "arrival", group: "student" };
}

/** Build a request to link each new parent to the listed students. */
export function generateParents(input: ParentInput): ParentArrival {
  return { ...input, kind: "arrival", group: "parent" };
}

/** Build an arrival with a specific staff role. */
export function generateStaff(input: StaffInput): StaffArrival {
  return { ...input, kind: "arrival", group: "staff" };
}

function failure(path: string, code = "invalid_reference", message = "Choose an eligible value for this school."): Result<never> {
  return { valid: false, diagnostics: [{ severity: "error", code, path, message }] };
}

function allocator({ roster, reservations }: CreationContext) {
  const history = { ...reservations };
  for (const file of identitySpaces) {
    history[file] = [...history[file] ?? [], ...roster.files[file]?.rows.map(row => row.sourcedId) ?? []];
  }
  return new IdAllocator(history);
}

/** Add records to a detached copy, validating all references against the complete resulting roster. */
export function createRecords(context: CreationContext, operation: CreationOperation | EntityOperation, effectiveDate?: string): Result<CreatedRecords> {
  if (operation?.kind !== "arrival" && operation?.fields) return appendEntity(context, operation, allocator(context));
  return appendArrivals(context, operation, allocator(context), effectiveDate);
}

export function appendArrivals(context: CreationContext, operation: CreationOperation | EntityOperation,
  ids: IdAllocator, effectiveDate?: string, provisionalRoles?: Set<string>): Result<CreatedRecords> {
  const parsed = arrival.safeParse(operation);
  if (!parsed.success) {
    const result = invalidConfig(parsed.error);
    for (const issue of result.diagnostics) {
      if (issue.path === "count") issue.message = "Enter a positive whole-person arrival count.";
    }
    return result;
  }
  const op = parsed.data;
  const settings = structuredClone(context.settings);
  const roster = structuredClone(context.roster);
  const { files } = roster;
  if (op.group === "student" && op.family && (op.parentsPerStudent !== undefined || settings.families?.mode !== "realistic")) {
    return failure("family", "invalid_family", "Choose a family in realistic mode without a fixed parent count.");
  }
  const schoolIndex = settings.schools.findIndex(s => s.sourcedId === op.school);
  const school = settings.schools[schoolIndex];
  if (!school || !files["orgs.csv"]?.rows.some(row => row.type === "school" && row.sourcedId === op.school)) return failure("school");
  const diagnostics: GeneratorDiagnostic[] = [];
  checkOverrides(op.overrides, op.count, school.grades, "overrides", diagnostics);
  if (diagnostics.length) return { valid: false, diagnostics };
  if (op.group === "student" && op.grade && !school.grades.includes(op.grade)) return failure("grade", "invalid_grade", "Choose a grade offered at this school.");
  const classes = op.group === "parent" ? [] : op.classIds ?? [];
  const enrollmentRole = op.group === "staff" ? enrollmentRoles[op.role] : "student";
  if (classes.length && !enrollmentRole) return failure("role", "invalid_role");
  const terms = classes.length && effectiveDate ? classTerms(roster) : undefined;
  const endDates = new Map<string, string>();
  for (const [i, classId] of classes.entries()) {
    const section = files["classes.csv"]?.rows.find(row => row.sourcedId === classId && row.schoolSourcedId === op.school);
    if (classes.indexOf(classId) !== i) return failure(`classIds[${i}]`, "duplicate_class", "Choose each initial class only once.");
    if (!section) return failure(`classIds[${i}]`, "invalid_reference", "Choose initial classes at the selected school.");
    if (effectiveDate && terms) {
      const end = classTermEndOn(classId, effectiveDate, terms);
      if (!end) return failure(`classIds[${i}]`, "outside_term", "The initial class has no term on the Effective date.");
      endDates.set(classId, end);
    }
  }
  const users = [...files["users.csv"]?.rows ?? []];
  const roles = [...files["roles.csv"]?.rows ?? []];
  const enrollments = [...files["enrollments.csv"]?.rows ?? []];
  const families = structuredClone(context.families) ??
    (op.group === "student" && settings.families?.mode === "realistic" ? [] : undefined);
  const people = new Map(users.map(user => [user.sourcedId, user]));
  const children: typeof users = [];
  if (op.group === "parent") {
    for (const [i, studentId] of op.studentIds.entries()) {
      const child = users.find(user => user.sourcedId === studentId);
      if (!child || children.includes(child) || !roles.some(role =>
        role.userSourcedId === studentId && role.role === "student" && role.orgSourcedId === op.school &&
        (!effectiveDate || ((!role.beginDate || role.beginDate <= effectiveDate) && (!role.endDate || effectiveDate < role.endDate)))
      )) return failure(`studentIds[${i}]`);
      children.push(child);
    }
  }
  const address = userAddress(settings, "", {
    diagnostics, email: new AddressRegistry("email", users.flatMap(user => user.email ?? [])),
    username: new AddressRegistry("username", users.map(user => user.username))
  });
  const faker = new Faker({ locale: [en] });
  faker.seed([settings.seed, schoolIndex, users.length]);
  const prefixes = { ...defaultPrefixes, ...settings.idPrefixes };
  function allocate(kind: IdKind, suffix: string) {
    return ids.allocate(kind, `${prefixes[kind]}-${suffix}`, {
      seed: settings.seed, year: settings.calendar.year, idFormats: school?.idFormats,
      schoolAbbreviation: school?.abbreviation, districtAbbreviation: settings.district?.abbreviation
    });
  }
  const pendingAddresses: (() => void)[] = [];
  const preferences = settings.families;
  const join = op.group === "student" && families && preferences?.mode === "realistic"
    ? familyArrivals(families, preferences, people,
      roles.filter(row => (row.role === "teacher" || row.role === "siteAdministrator") &&
        (effectiveDate ? activeOn(row, effectiveDate) : !row.endDate)).map(row => row.userSourcedId),
      [settings.seed, schoolIndex, users.length], () => allocate("parent", "1"),
      (id, random) => {
        const adult = createUser(random, { schoolIndex, role: "parent", address, id, orgId: op.school,
          status: undefined, dateLastModified: undefined, grade: "", agentSourcedIds: [], pendingAddresses });
        users.push(adult);
        return adult;
      })
    : undefined;
  function add(id: string, role: "parent" | "student" | StaffArrival["role"], agentSourcedIds: string[], grade = "", override?: z.infer<typeof studentOverride>) {
    const person = createUser(faker, { schoolIndex, role, address, id, orgId: op.school, pendingAddresses: join ? pendingAddresses : undefined,
      status: undefined, dateLastModified: undefined, grade, agentSourcedIds, override });
    users.push(person);
    const managed = provisionalRoles && role === "parent" && op.group === "parent" &&
      children.every(child => families?.some(family => family.studentIds.includes(child.sourcedId)));
    const assignment = createRole(id, role, op.school, undefined, undefined, user => allocate("role", user));
    if (managed) provisionalRoles.add(assignment.sourcedId);
    roles.push({ ...assignment, beginDate: effectiveDate });
    return person;
  }
  try {
    const kind = op.group === "staff" ? (op.role === "teacher" ? "teacher" : "admin") : op.group;
    const overrides = new Map<number, z.infer<typeof studentOverride>>(op.overrides?.map((item, i) => {
      if (item.sourcedId) ids.reserve(kind, item.sourcedId, `overrides[${i}].sourcedId`);
      return [item.index, item] as const;
    }));
    for (let i = 0; i < op.count; i++) {
      const override = overrides.get(i);
      const user = override?.sourcedId ?? allocate(kind, String(i + 1));
      if (op.group === "parent") {
        for (const child of children) {
          child.agentSourcedIds = [...child.agentSourcedIds ?? [], user];
          const family = families?.find(row => row.studentIds.includes(child.sourcedId));
          if (!family) continue;
          if (!family.adultIds.includes(user)) family.adultIds.push(user);
          family.relationships.push({ studentId: child.sourcedId, adultId: user, relationship: "parent", role: "parent" });
        }
        add(user, "parent", [...op.studentIds], "", override);
      } else if (op.group === "staff") {
        add(user, op.role, [], "", override);
      } else if (join) {
        const grade = override?.grade ?? op.grade ?? school.grades[i % school.grades.length]!;
        const student = add(user, "student", [], grade, override);
        const links = join({ studentId: user, schoolIndex, grade }, student, !!override?.familyName, op);
        if (!links) return failure("family.familyId", "invalid_family", "Choose a family with a student and specify any ambiguous contact roles first.");
        for (const pair of links) {
          const adult = people.get(pair.adultId);
          if (!adult || !pair.role) return failure("family.familyId", "invalid_family");
          adult.enabledUser = true;
          adult.agentSourcedIds = [...adult.agentSourcedIds ?? [], user];
          student.agentSourcedIds!.push(pair.adultId);
          const added = ensureFamilyRole(roles, { adultId: pair.adultId, school: op.school, role: pair.role }, effectiveDate, id => allocate("role", id));
          if (added) provisionalRoles?.add(added.sourcedId);
        }
      } else {
        const links: string[] = [];
        for (let j = 0; j < (op.parentsPerStudent ?? school.counts.parentsPerStudent); j++) {
          const parent = allocate("parent", "1");
          links.push(parent);
          add(parent, "parent", [user]);
        }
        add(user, "student", links, override?.grade ?? op.grade ?? school.grades[i % school.grades.length], override);
      }
      for (const classId of classes) {
        const enrollmentId = allocate("enrollment", classId + "-" + user);
        enrollments.push({ ...createEnrollment(enrollmentId, classId, op.school, user, enrollmentRole!, enrollmentRole === "teacher" ? false : undefined, undefined, undefined),
          beginDate: effectiveDate, endDate: endDates.get(classId) });
      }
    }
  } catch (error) {
    if (error instanceof IdError) return { valid: false, diagnostics: [error.diagnostic] };
    throw error;
  }
  for (const resolve of pendingAddresses) resolve();
  if (diagnostics.length) return { valid: false, diagnostics };
  files["users.csv"] = { mode: "bulk", rows: users };
  files["roles.csv"] = { mode: "bulk", rows: roles };
  if (classes.length) files["enrollments.csv"] = { mode: "bulk", rows: enrollments };
  if ((join || op.group === "parent") && families) writeFamilyMetadata(roster, families, preferences?.metadata);
  const checked = createOneRoster({ version: "1.2" }).validate(roster);
  return checked.valid
    ? { valid: true, data: { roster, settings, families, reservations: ids.snapshot() }, diagnostics: checked.diagnostics }
    : { valid: false, diagnostics: checked.diagnostics };
}
