import { expect, it } from "vitest";
import { createOneRoster, type AuthoredFileSet, type RecordId } from "../src/index.js";

const binding = createOneRoster({ version: "1.2" });
const student = {
  sourcedId: "001",
  enabledUser: false,
  username: "sam",
  givenName: "Samuel",
  familyName: "Lee",
  identifier: "00042",
  preferredGivenName: "Sam",
  preferredMiddleName: "J",
  preferredFamilyName: "Li",
  userMasterIdentifier: "00001",
  primaryOrgSourcedId: "A",
  pronouns: "they/them",
  userIds: [
    { type: "LDAP", id: "0012" },
    { type: "LTI", id: "003" }
  ],
  agentSourcedIds: ["002"],
  grades: ["03", "04"]
};
const role = {
  sourcedId: "r1",
  userSourcedId: "001",
  orgSourcedId: "A",
  roleType: "primary",
  role: "student"
} as const;
const files = {
  "users.csv": {
    mode: "bulk",
    rows: [
      student,
      { sourcedId: "002", enabledUser: true, username: "pat", givenName: "Pat", familyName: "Lee" }
    ]
  },
  "roles.csv": {
    mode: "bulk",
    rows: [
      { ...role, userProfileSourcedId: "p", beginDate: "2024-02-29" },
      { ...role, sourcedId: "r2", roleType: "secondary", role: "ext:mentor" },
      { ...role, sourcedId: "r3", userSourcedId: "002", role: "parent" }
    ]
  },
  "userProfiles.csv": {
    mode: "bulk",
    rows: [
      {
        sourcedId: "p",
        userSourcedId: "001",
        profileType: "School",
        vendorId: "0003",
        credentialType: "Portal",
        username: "sam",
        "metadata.vendor": "00"
      }
    ]
  },
  "demographics.csv": {
    mode: "bulk",
    rows: [{ sourcedId: "001", birthDate: "2017-01-01", white: false, sex: "ext:private" }]
  },
  "orgs.csv": { mode: "bulk", rows: [{ sourcedId: "A", name: "School", type: "school" }] }
} satisfies AuthoredFileSet["files"];

it("exchanges user identity and multiple roles without merging assignments", () => {
  const written = binding.write({ files });
  if (!written.valid) throw Error(JSON.stringify(written.diagnostics));
  expect(written.data.find((entry) => entry.name === "users.csv")?.content).toContain(
    '"{LDAP:0012},{LTI:003}"'
  );
  const parsed = binding.parse(written.data);
  if (!parsed.valid) throw Error(JSON.stringify(parsed.diagnostics));
  const rows = parsed.data.files["users.csv"]!.rows;
  expect(rows[0]).toMatchObject(student);
  expect(rows[1]).toMatchObject({ userIds: [], agentSourcedIds: [], grades: [] });
  expect(parsed.data.files).toMatchObject(files);
  expect(binding.write(parsed.data)).toEqual(written);
  const agent: RecordId<"users"> = rows[0]!.agentSourcedIds[0]!;
  // @ts-expect-error An organization cannot identify a user.
  const wrongUser: RecordId<"users"> = parsed.data.files["roles.csv"]!.rows[0]!.orgSourcedId;
  expect(agent).not.toBe(wrongUser);
});

it("limits active primary roles to one per user and organization", () => {
  const result = binding.validate({
    files: {
      ...files,
      "roles.csv": { mode: "bulk", rows: [role, { ...role, sourcedId: "other", role: "teacher" }] }
    }
  });
  expect(result.diagnostics).toContainEqual(
    expect.objectContaining({
      file: "roles.csv",
      record: 3,
      field: "roleType",
      code: "duplicate_primary"
    })
  );
});

it("requires a role for each bulk user even if the user has no primary organization", () => {
  const result = binding.validate({
    files: {
      ...files,
      "roles.csv": { mode: "bulk", rows: [role] }
    }
  });
  expect(result.diagnostics).toContainEqual(
    expect.objectContaining({
      file: "users.csv",
      record: 3,
      field: "sourcedId",
      code: "missing_role"
    })
  );
});

it("rejects an existing profile belonging to another user regardless of file order", () => {
  const result = binding.validate({
    files: {
      ...files,
      "userProfiles.csv": {
        mode: "bulk",
        rows: [{ ...files["userProfiles.csv"].rows[0]!, userSourcedId: "002" }]
      }
    }
  });
  expect(result.diagnostics).toContainEqual(
    expect.objectContaining({
      file: "roles.csv",
      record: 2,
      field: "userProfileSourcedId",
      code: "profile_user_mismatch"
    })
  );
});

it("reports missing bulk agent, primary organization, role, profile and demographic targets", () => {
  const result = binding.validate({
    files: {
      ...files,
      "users.csv": { mode: "bulk", rows: [{ ...student, primaryOrgSourcedId: "B" }] },
      "roles.csv": {
        mode: "bulk",
        rows: [{ ...role, orgSourcedId: "C", userSourcedId: "002", userProfileSourcedId: "missing" }]
      },
      "demographics.csv": { mode: "bulk", rows: [{ sourcedId: "003" }] }
    }
  });
  expect(
    result.diagnostics
      .filter((d) => d.code === "missing_reference")
      .map((d) => d.field)
      .sort()
  ).toEqual([
    "agentSourcedIds",
    "orgSourcedId",
    "primaryOrgSourcedId",
    "sourcedId",
    "userProfileSourcedId",
    "userSourcedId"
  ]);
});

it("exchanges standalone delta identities with external references", () => {
  const change = { status: "active", dateLastModified: "2024-02-29T00:00:00.000Z" } as const;
  const written = binding.write({
    files: {
      "users.csv": { mode: "delta", rows: [{ ...student, ...change }] },
      "roles.csv": { mode: "delta", rows: [{ ...role, userSourcedId: "002", ...change }] },
      "userProfiles.csv": { mode: "delta", rows: [{ ...files["userProfiles.csv"].rows[0]!, ...change }] },
      "demographics.csv": { mode: "delta", rows: [{ sourcedId: "001", ...change, asian: true }] }
    }
  });
  if (!written.valid) throw Error(JSON.stringify(written.diagnostics));
  const parsed = binding.parse(written.data);
  if (!parsed.valid) throw Error(JSON.stringify(parsed.diagnostics));
  expect(parsed.data.files["demographics.csv"]?.rows[0]).toMatchObject({ ...change, asian: true });
  expect(binding.write(parsed.data)).toEqual(written);
});

it("rejects malformed compound identifiers and invalid boolean cells on upload", () => {
  const written = binding.write({ files });
  if (!written.valid) throw Error(JSON.stringify(written.diagnostics));
  const invalid = written.data.map(({ name, content }) => ({
    name,
    content: content.replace("{LDAP:0012}", "0012").replace("false", "0")
  }));
  const result = binding.parse(invalid);
  expect(result.diagnostics.filter((d) => d.code === "invalid_field").map((d) => d.field)).toEqual([
    "enabledUser",
    "userIds",
    "white"
  ]);
});

it("rejects empty extension terms and non-positive role intervals", () => {
  const result = binding.validate({
    files: {
      ...files,
      "roles.csv": {
        mode: "bulk",
        rows: [
          { ...role, role: "ext:" },
          { ...role, sourcedId: "bad", beginDate: "2024-02-01", endDate: "2024-01-01" }
        ]
      }
    }
  });
  expect(result.diagnostics.filter((d) => d.code === "invalid_field").map((d) => d.field)).toEqual([
    "role",
    "endDate"
  ]);
});
