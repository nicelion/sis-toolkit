import { expect, it } from "vitest";
import { createOneRoster } from "@nicelion/oneroster";
import { generateFileSet } from "../src/index.js";

const binding = createOneRoster({ version: "1.2" });
function generate(...args: Parameters<typeof generateFileSet>) {
  const result = generateFileSet(...args);
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  return result.data;
}

const counts = { students: 1, teachers: 1, admins: 1, parentsPerStudent: 1, courses: 1, classes: 1 };

it("supports per-school defaults for counts and district assignment", () => {
  const dataset = generate({
    seed: 79,
    defaults: { counts },
    district: { name: "Anderson School District Five" },
    schools: [{
      name: "T.L. Hanna High School",
      counts: { students: 3, teachers: 2, parentsPerStudent: 2, courses: 2, classes: 2 }
    }]
  });
  const district = dataset.files["orgs.csv"]!.rows.find(
    (org) => org.name === "Anderson School District Five"
  );
  const school = dataset.files["orgs.csv"]!.rows.find((org) => org.name === "T.L. Hanna High School");

  expect(district?.type).toBe("district");
  expect(school?.type).toBe("school");
  expect(school?.parentSourcedId).toBe(district?.sourcedId);
  expect(dataset.files["roles.csv"]!.rows.filter((row) => row.role === "student")).toHaveLength(3);
  expect(dataset.files["roles.csv"]!.rows.filter((row) => row.role === "teacher")).toHaveLength(2);
  expect(dataset.files["roles.csv"]!.rows.filter((row) => row.role === "siteAdministrator")).toHaveLength(
    1
  );
  expect(dataset.files["roles.csv"]!.rows.filter((row) => row.role === "parent")).toHaveLength(6);
  expect(dataset.files["courses.csv"]!.rows).toHaveLength(2);
  expect(dataset.files["classes.csv"]!.rows).toHaveLength(2);
  expect(binding.validate(dataset).diagnostics).toEqual([]);
});

it("supports fixed district and school sourcedIds", () => {
  const dataset = generate({
    seed: 81,
    district: { name: "Greenville County School District", sourcedId: "greenville-csd" },
    schools: [
      { name: "J.L. Mann High School", sourcedId: "jl-mann-high" },
      { name: "Eastside High School", sourcedId: "eastside-high" }
    ],
    defaults: { counts }
  });
  const district = dataset.files["orgs.csv"]!.rows.find(
    (org) => org.name === "Greenville County School District"
  );
  const mann = dataset.files["orgs.csv"]!.rows.find((org) => org.name === "J.L. Mann High School");
  const eastside = dataset.files["orgs.csv"]!.rows.find((org) => org.name === "Eastside High School");

  expect(district?.sourcedId).toBe("greenville-csd");
  expect(mann?.sourcedId).toBe("jl-mann-high");
  expect(mann?.parentSourcedId).toBe("greenville-csd");
  expect(eastside?.sourcedId).toBe("eastside-high");
  expect(eastside?.parentSourcedId).toBe("greenville-csd");
  expect(dataset.files["users.csv"]!.rows.some((user) => user.primaryOrgSourcedId === "jl-mann-high")).toBe(
    true
  );
  expect(dataset.files["roles.csv"]!.rows.some((role) => role.orgSourcedId === "eastside-high")).toBe(true);
  expect(dataset.files["courses.csv"]!.rows.some((course) => course.orgSourcedId === "jl-mann-high")).toBe(
    true
  );
  expect(
    dataset.files["classes.csv"]!.rows.some((classRow) => classRow.schoolSourcedId === "eastside-high")
  ).toBe(true);
  expect(
    dataset.files["enrollments.csv"]!.rows.some(
      (enrollment) => enrollment.schoolSourcedId === "jl-mann-high"
    )
  ).toBe(true);
  expect(binding.validate(dataset).diagnostics).toEqual([]);
});

it("uses school default domains for generated school users", () => {
  const dataset = generate({
    seed: 80,
    schools: [{ domain: "students.anderson5.net", counts: { ...counts, students: 2 } }]
  });
  expect(dataset.files["users.csv"]!.rows).toHaveLength(6);
  expect(
    dataset.files["users.csv"]!.rows.every((user) => user.email?.endsWith("@students.anderson5.net"))
  ).toBe(true);
  expect(binding.validate(dataset).diagnostics).toEqual([]);
});

const settings = {
  seed: 77,
  defaults: { counts },
  district: { name: "Lake District", sourcedId: "00123" },
  schools: [
    { name: "North", sourcedId: "north", courses: [{ subjects: ["Math", "Science"], sections: 2 }] },
    { name: "South", sourcedId: "south", domain: "south.example.edu", grades: ["07"] }
  ],
  idPrefixes: { student: "pupil" },
  systemName: "Test SIS",
  systemCode: "001"
};

it("reproduces a named district with stable identities through a bulk ZIP", () => {
  const roster = generate(settings);
  expect(roster).toEqual(generate(settings));
  expect(binding.validate(roster).diagnostics).toEqual([]);
  const zip = binding.write(roster, "zip");
  if (!zip.valid) throw new Error(JSON.stringify(zip.diagnostics));
  const result = binding.parse(zip.data);
  if (!result.valid) throw new Error(JSON.stringify(result.diagnostics));
  const { files, manifest } = result.data;
  expect(manifest).toMatchObject({
    "source.systemName": "Test SIS",
    "source.systemCode": "001",
    "file.users": "bulk",
    "file.roles": "bulk"
  });
  expect(files["orgs.csv"]?.rows).toMatchObject([
    { name: "Lake District", sourcedId: "00123" },
    { name: "North", sourcedId: "north", parentSourcedId: "00123" },
    { name: "South", sourcedId: "south", parentSourcedId: "00123" }
  ]);
  expect(files["users.csv"]?.rows.find((row) => row.sourcedId === "pupil-2")).toMatchObject({
    primaryOrgSourcedId: "south",
    grades: ["07"],
    enabledUser: true,
    email: expect.stringMatching(/@south\.example\.edu$/)
  });
  expect(files["roles.csv"]?.rows.find((row) => row.userSourcedId === "pupil-2")).toMatchObject({
    role: "student",
    roleType: "primary",
    orgSourcedId: "south"
  });
  expect(files["classes.csv"]?.rows).toMatchObject([
    { courseSourcedId: "course-1-1", subjects: ["Math", "Science"] },
    { courseSourcedId: "course-1-1", subjects: ["Math", "Science"] },
    { courseSourcedId: "course-2-1", grades: ["07"] }
  ]);
  expect(files["enrollments.csv"]?.rows).toContainEqual(
    expect.objectContaining({
      classSourcedId: "class-2-1",
      userSourcedId: "teacher-2",
      primary: true
    })
  );
});

it("selects a standalone Delta with the same identities as the complete roster", () => {
  const full = generate(settings, { mode: "delta" });
  const partial = generate(settings, {
    mode: "delta",
    files: ["users", "enrollments.csv"]
  });
  expect(partial.files).toEqual({
    "users.csv": full.files["users.csv"],
    "enrollments.csv": full.files["enrollments.csv"]
  });
  expect(partial.files["users.csv"]?.rows[0]).toMatchObject({
    sourcedId: "parent-1",
    status: "active",
    dateLastModified: "2026-01-01T00:00:00.000Z"
  });
  expect(binding.validate(partial)).toMatchObject({ valid: true, referenceCheck: "standalone" });
  const csv = binding.write(partial);
  if (!csv.valid) throw new Error(JSON.stringify(csv.diagnostics));
  const parsed = binding.parse(csv.data);
  if (!parsed.valid) throw new Error(JSON.stringify(parsed.diagnostics));
  expect(parsed.data.manifest).toMatchObject({
    "file.users": "delta",
    "file.enrollments": "delta",
    "file.classes": "absent",
    "file.orgs": "absent"
  });
});

it("rejects unknown selectors instead of silently producing an empty Delta", () => {
  expect(generateFileSet(settings, { files: ["enrolments" as never] })).toMatchObject({ valid: false });
});

it("omits files with no records for an empty school", () => {
  const roster = generate({
    schools: [{ counts: { students: 0, teachers: 0, admins: 0, courses: 0, classes: 0 } }]
  });
  expect(binding.validate(roster).diagnostics).toEqual([]);
  expect(Object.keys(roster.files).sort()).toEqual(["academicSessions.csv", "orgs.csv"]);
});

it("keeps students, staff and academic assignments stable across fixed parent counts", () => {
  function population(parentsPerStudent: number) {
    const settings = {
      seed: 79, defaults: { counts: { ...counts, students: 4, parentsPerStudent } },
      schools: [{ overrides: { students: [{ index: 1, givenName: "Emma" }] } }, {}]
    };
    const result = generateFileSet(settings);
    if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
    expect(generateFileSet(settings)).toEqual(result);
    const files = result.data.files;
    const users = files["users.csv"]!.rows;
    const students = users.filter(user => user.sourcedId.startsWith("student-"));
    expect(students[1]!.givenName).toBe("Emma");
    for (const student of students) expect(student.agentSourcedIds).toHaveLength(parentsPerStudent);
    return {
      students: students.map(({ sourcedId, givenName, grades, primaryOrgSourcedId }) =>
        ({ sourcedId, givenName, grades, primaryOrgSourcedId })),
      staff: users.filter(user => /^(teacher|admin)-/.test(user.sourcedId)),
      classes: files["classes.csv"], enrollments: files["enrollments.csv"]
    };
  }
  expect(population(3)).toEqual(population(0));
});
