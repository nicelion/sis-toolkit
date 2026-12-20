import { expect, it } from "vitest";
import { createOneRoster } from "@nicelion/oneroster";
import { generateFileSet, previewEmail, previewUsername } from "../src/index.js";

const counts = { students: 1, parentsPerStudent: 1, teachers: 1, admins: 1 };
const template = "{firstName}.{lastName}.{role}.{sourcedId}@{schoolAbbreviation}.{districtAbbreviation}.{domain}";

it("renders the same school and primary role variables in previews and parsed users", () => {
  expect(previewEmail({ template, firstName: "Éva", lastName: "de León", role: "siteAdministrator",
    sourcedId: "001", districtAbbreviation: "PV", schoolAbbreviation: "MS", domain: "East.test" }))
    .toMatchObject({ valid: true, data: "eva.de-leon.admin.001@ms.pv.east.test" });
  const generated = generateFileSet({
    district: { abbreviation: "PV" },
    defaults: { counts, emails: { student: template, admin: template, teacher: template, parent: "unused@example.test" } },
    schools: [{ abbreviation: "MŚ", domain: "East.test", emails: { parent: template } }]
  });
  if (!generated.valid) throw Error(JSON.stringify(generated.diagnostics));
  const binding = createOneRoster({ version: "1.2" });
  const csv = binding.write(generated.data);
  if (!csv.valid) throw Error(JSON.stringify(csv.diagnostics));
  const parsed = binding.parse(csv.data);
  if (!parsed.valid) throw Error(JSON.stringify(parsed.diagnostics));
  const users = parsed.data.files["users.csv"]!.rows;
  expect(users).toHaveLength(4);
  for (const user of users) {
    const primary = parsed.data.files["roles.csv"]!.rows.find(row =>
      row.userSourcedId === user.sourcedId && row.roleType === "primary")!;
    expect(previewEmail({ template, role: primary.role, firstName: user.givenName, lastName: user.familyName,
      sourcedId: user.sourcedId, districtAbbreviation: "PV", schoolAbbreviation: "MS", domain: "East.test" }))
      .toMatchObject({ valid: true, data: user.email });
    expect(user.email).toMatch(/\.(admin|teacher|student|parent)\..+@ms\.pv\.east\.test$/);
  }
});

it("distinguishes missing values from unknown variables before generating any users", () => {
  const template = "{constructor}.{schoolAbbreviation}.{schoolAbbreviation}@{domain}";
  const errors = [{ code: "unknown_template_variable" }, { code: "missing_template_variable" }];
  expect(previewEmail({ template, domain: "example.edu" })).toMatchObject({ valid: false, diagnostics: errors });
  expect(generateFileSet({ schools: [{ emails: { student: template } }] })).toMatchObject({
    valid: false, diagnostics: errors.map(error => ({ ...error, path: "schools[0].emails.student" }))
  });
});

it("reserves addresses across schools and previews collisions against existing users", () => {
  const defaults = {
    counts, emails: { student: "same@{domain}" }, usernames: { student: "same" }
  };
  const schools = [{}, {}, {}];
  const result = generateFileSet({ defaults, schools });
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  const binding = createOneRoster({ version: "1.2" });
  const csv = binding.write(result.data);
  if (!csv.valid) throw Error(JSON.stringify(csv.diagnostics));
  const parsed = binding.parse(csv.data);
  if (!parsed.valid) throw Error(JSON.stringify(parsed.diagnostics));
  const students = parsed.data.files["users.csv"]!.rows.filter(row => row.username.startsWith("same"));
  expect(students).toMatchObject([
    { username: "same", email: "same@example.edu" },
    { username: "same2", email: "same2@example.edu" },
    { username: "same3", email: "same3@example.edu" }
  ]);
  expect(previewUsername({ template: "{firstName}", firstName: "Éva", existing: ["eva"] }))
    .toMatchObject({ valid: true, data: "eva2" });
  expect(previewUsername({ template: "ignored", override: "Éva", existing: ["Éva"] }))
    .toMatchObject({ valid: false, diagnostics: [{ code: "username_collision" }] });
  const address = { template: "same@example.edu", existing: ["Same@example.edu", "same2@example.edu"] };
  expect(previewEmail(address)).toMatchObject({ valid: true, data: students[2]!.email });
  expect(previewEmail({ ...address, override: "Same@example.edu" })).toMatchObject({ valid: false });
  expect(previewEmail({ ...address, collisionPolicy: "allow", override: "Same@example.edu" }))
    .toMatchObject({ valid: true, data: "Same@example.edu" });
  expect(generateFileSet({ schools, defaults: { ...defaults, collisionPolicy: "reject" } }))
    .toMatchObject({ valid: false, diagnostics: expect.arrayContaining([
      expect.objectContaining({ code: "username_collision" }), expect.objectContaining({ code: "email_collision" })
    ]) });
  const allowed = generateFileSet({ schools, defaults: { ...defaults, collisionPolicy: "allow" } });
  if (!allowed.valid) throw Error(JSON.stringify(allowed.diagnostics));
  expect(allowed.data.files["users.csv"]!.rows.filter(row => row.username === "same" && row.email === "same@example.edu"))
    .toHaveLength(3);
});

it("locates unknown inherited username tokens at their source even without schools", () => {
  expect(generateFileSet({ schoolCount: 0, defaults: { usernames: { teacher: "{typo}" } } }))
    .toMatchObject({ valid: false, diagnostics: [
      { code: "unknown_template_variable", path: "defaults.usernames.teacher" }
    ] });
});

it("keeps inherited role templates when a school omits an optional value", () => {
  const result = generateFileSet({
    defaults: { counts, emails: { student: "student@example.test" } },
    schools: [{ emails: { student: undefined } }]
  });
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  expect(result.data.files["users.csv"]!.rows.some(user => user.email === "student@example.test")).toBe(true);
});

it("reserves explicit parent addresses before suffixing generated student addresses", () => {
  const settings = { schools: [{
    counts, usernames: { student: "lee" }, emails: { student: "lee@example.edu" },
    overrides: { parents: [{ index: 0, username: "Lee", email: "Lee@example.edu" }] }
  }] };
  const result = generateFileSet(settings);
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  expect(result.data.files["users.csv"]!.rows.slice(0, 2)).toMatchObject([
    { username: "Lee", email: "Lee@example.edu" },
    { username: "lee2", email: "lee2@example.edu" }
  ]);
});
