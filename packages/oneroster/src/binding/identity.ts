import { z } from "zod";
import { date, extension, id, standardFields, stringList } from "./common.js";
import { boolean, list, type CellCodec } from "./cells.js";
import type { ParsedRow } from "./schema.js";
import type { Issue, Report } from "./diagnostics.js";

const required = z.string().min(1);
const optional = z.string().optional();
const externalId = z.object({
  type: z.string().regex(/^[^{}:,\r\ud800-\udfff]+$/u),
  id: z.string().regex(/^[^{},\r\ud800-\udfff]+$/u)
});

export const identitySchemas = {
  "users.csv": z.object({
    ...standardFields("users"),
    enabledUser: z.boolean(),
    username: required,
    userIds: z.array(externalId).default([]),
    givenName: required,
    familyName: required,
    middleName: optional,
    identifier: optional,
    email: optional,
    sms: optional,
    phone: optional,
    agentSourcedIds: z.array(id<"users">()).default([]),
    grades: stringList,
    password: optional,
    userMasterIdentifier: optional,
    preferredGivenName: optional,
    preferredMiddleName: optional,
    preferredFamilyName: optional,
    primaryOrgSourcedId: id<"orgs">().optional(),
    pronouns: optional
  }),
  "roles.csv": z
    .object({
      ...standardFields("roles"),
      userSourcedId: id<"users">(),
      roleType: z.enum(["primary", "secondary"]),
      role: z.union([
        z.enum([
          "aide",
          "counselor",
          "districtAdministrator",
          "guardian",
          "parent",
          "principal",
          "proctor",
          "relative",
          "siteAdministrator",
          "student",
          "systemAdministrator",
          "teacher"
        ]),
        extension
      ]),
      beginDate: date.optional(),
      endDate: date.optional(),
      orgSourcedId: id<"orgs">(),
      userProfileSourcedId: id<"userProfiles">().optional()
    })
    .refine(({ beginDate, endDate }) => !beginDate || !endDate || beginDate < endDate, { path: ["endDate"] }),
  "userProfiles.csv": z.object({
    ...standardFields("userProfiles"),
    userSourcedId: id<"users">(),
    profileType: required,
    vendorId: required,
    applicationId: optional,
    description: optional,
    credentialType: required,
    username: required,
    password: optional
  }),
  "demographics.csv": z.object({
    ...standardFields("users"),
    birthDate: date.optional(),
    sex: z.union([z.enum(["male", "female", "unspecified", "other"]), extension]).optional(),
    americanIndianOrAlaskaNative: z.boolean().optional(),
    asian: z.boolean().optional(),
    blackOrAfricanAmerican: z.boolean().optional(),
    nativeHawaiianOrOtherPacificIslander: z.boolean().optional(),
    white: z.boolean().optional(),
    demographicRaceTwoOrMoreRaces: z.boolean().optional(),
    hispanicOrLatinoEthnicity: z.boolean().optional(),
    countryOfBirthCode: optional,
    stateOfBirthAbbreviation: optional,
    cityOfBirth: optional,
    publicSchoolResidenceStatus: optional
  })
};

const userIds: CellCodec = {
  decode: (raw) =>
    raw
      ? raw.split(",").map((item) => {
          const match = /^\{([^:]+):([\s\S]+)\}$/.exec(item);
          return match && { type: match[1], id: match[2] };
        })
      : [],
  encode: (value) =>
    (value as z.output<typeof externalId>[]).map(({ type, id }) => `{${type}:${id}}`).join(",")
};

export const identityCodecs = {
  "users.csv": { enabledUser: boolean, userIds, agentSourcedIds: list, grades: list },
  "roles.csv": {},
  "userProfiles.csv": {},
  "demographics.csv": {
    americanIndianOrAlaskaNative: boolean,
    asian: boolean,
    blackOrAfricanAmerican: boolean,
    nativeHawaiianOrOtherPacificIslander: boolean,
    white: boolean,
    demographicRaceTwoOrMoreRaces: boolean,
    hispanicOrLatinoEthnicity: boolean
  }
};

export class IdentityChecks {
  private bulkUsers = new Map<string, number>();
  private usersWithRoles = new Set<string>();
  private profileUsers = new Map<string, string>();
  private roleProfiles: { profile: string; user: string; record: number }[] = [];
  readonly students = new Set<string>();
  private primaryRoles = new Set<string>();

  add(row: ParsedRow, record: number, issue: Issue) {
    if ("enabledUser" in row && !row.status) this.bulkUsers.set(row.sourcedId, record);
    if ("profileType" in row) this.profileUsers.set(row.sourcedId, row.userSourcedId);
    if ("roleType" in row) {
      if (row.status !== "tobedeleted") {
        this.usersWithRoles.add(row.userSourcedId);
        if (row.role === "student") this.students.add(row.userSourcedId);
      }
      if (row.userProfileSourcedId)
        this.roleProfiles.push({ profile: row.userProfileSourcedId, user: row.userSourcedId, record });
    }
    if ("roleType" in row && row.roleType === "primary" && row.status !== "tobedeleted") {
      const key = JSON.stringify([row.userSourcedId, row.orgSourcedId]);
      if (this.primaryRoles.has(key))
        issue(
          "duplicate_primary",
          "Only one primary role per user and organization is allowed.",
          record,
          "roleType"
        );
      this.primaryRoles.add(key);
    }
  }

  resolve(report: Report) {
    for (const { profile, user, record } of this.roleProfiles) {
      const owner = this.profileUsers.get(profile);
      if (owner && owner !== user)
        report.file("roles.csv")(
          "profile_user_mismatch",
          "Role and profile must identify the same user.",
          record,
          "userProfileSourcedId"
        );
    }
    for (const [user, record] of this.bulkUsers) {
      if (!this.usersWithRoles.has(user))
        report.file("users.csv")(
          "missing_role",
          "Bulk user requires a role in roles.csv.",
          record,
          "sourcedId"
        );
    }
  }
}
