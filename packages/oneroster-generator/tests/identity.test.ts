import { expect, it } from "vitest";
import { createOneRoster } from "@nicelion/oneroster";
import { generateFileSet, resolveConfig, type DistrictConfig } from "../src/index.js";

const counts = { students: 1, parentsPerStudent: 1, teachers: 1, admins: 1, courses: 1, classes: 1 };
const sequence = { kind: "sequence", padding: 3 } as const;
const district: DistrictConfig = {
  defaults: { counts },
  schoolCount: 1,
  idFormats: {
    district: sequence, school: sequence,
    student: sequence, parent: sequence, teacher: sequence, admin: sequence,
    course: sequence, class: sequence, role: sequence, enrollment: sequence,
    schoolYear: sequence, term: sequence
  }
};

it("shares sequences within each file across roles and districts, preserving later fixed IDs", () => {
  const result = generateFileSet({ districts: [district, { ...district, district: { sourcedId: "001" } }] });
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  const csv = createOneRoster({ version: "1.2" });
  const written = csv.write(result.data);
  if (!written.valid) throw Error(JSON.stringify(written.diagnostics));
  const parsed = csv.parse(written.data);
  if (!parsed.valid) throw Error(JSON.stringify(parsed.diagnostics));
  const files = parsed.data.files;
  expect(files["orgs.csv"]?.rows.map(row => row.sourcedId)).toEqual(["002", "003", "001", "004"]);
  expect(files["users.csv"]?.rows.map(row => row.sourcedId)).toEqual(["004", "001", "002", "003", "008", "005", "006", "007"]);
  expect(files["classes.csv"]?.rows[1]).toMatchObject({ sourcedId: "002", courseSourcedId: "002", termSourcedIds: ["004"] });
  expect(files["enrollments.csv"]?.rows[3]).toMatchObject({ sourcedId: "004", userSourcedId: "005" });
  expect(files["roles.csv"]?.rows[7]).toMatchObject({ sourcedId: "007", userSourcedId: "007" });
});

it("expands inherited templates and school overrides before filtering files", () => {
  const config: DistrictConfig = {
    ...district, schoolCount: undefined, district: { abbreviation: "LD" },
    schools: [{ abbreviation: "E" }, { idFormats: { student: { ...sequence, prefix: "P", start: 7 } } }],
    idFormats: { student: { kind: "template", template: "{districtAbbreviation}-{schoolAbbreviation}-{year}-{sequence}", padding: 2 } }
  };
  const full = generateFileSet(config);
  const delta = generateFileSet(config, { mode: "delta", files: ["users"] });
  for (const result of [full, delta]) {
    if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
    expect(result.data.files["users.csv"]?.rows.map(row => row.sourcedId)).toEqual([
      "parent-1", "LD-E-2026-01", "teacher-1", "admin-1", "parent-2", "P007", "teacher-2", "admin-2"
    ]);
  }
});

it("reproduces UUID vectors under interleaving and retries", () => {
  function student(seed: number) {
    const result = generateFileSet({ ...district, seed, idFormats: { student: { kind: "uuid" } } });
    if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
    return result.data.files["users.csv"]?.rows[1]?.sourcedId;
  }
  expect(student(42)).toBe("391aee9f-3100-8374-90d9-6102e4c41f36");
  expect(student(7)).toBe("8459ddf3-d60c-831b-b2f2-a0ac7810b243");
  expect(student(42)).toBe("391aee9f-3100-8374-90d9-6102e4c41f36");
});

it("diagnoses ambiguous formats, unsupported templates, missing tokens and exhausted ranges", () => {
  expect(resolveConfig({ idPrefixes: { student: "p" }, idFormats: { student: sequence } })).toMatchObject({
    valid: false, diagnostics: [{ code: "conflicting_input", path: "idFormats.student" }]
  });
  for (const template of ["{sequence}-{unknown}", "fixed", "{{sequence}"]) {
    expect(resolveConfig({ idFormats: { student: { kind: "template", template } } })).toMatchObject({
      valid: false, diagnostics: [{ path: "idFormats.student.template" }]
    });
  }
  expect(generateFileSet({ ...district, idFormats: { student: { kind: "template", template: "{schoolAbbreviation}-{sequence}" } } })).toMatchObject({
    valid: false, diagnostics: [{ code: "missing_id_variable", path: "idFormats.student.template" }]
  });
  expect(generateFileSet({ ...district, idFormats: { ...district.idFormats, parent: { ...sequence, end: 1 } } }, { files: [] })).toMatchObject({
    valid: false, diagnostics: [{ code: "id_exhausted", path: "idFormats.parent" }]
  });
  const fixed = { district: { sourcedId: "001" } };
  expect(generateFileSet({ districts: [fixed, fixed] })).toMatchObject({
    valid: false, diagnostics: [{ code: "conflicting_input", path: "districts[1].district.sourcedId" }]
  });
});

it("allocates shared sequences and address suffixes to students and staff before fixed parents", () => {
  function people(parentsPerStudent: number) {
    const usernames = { student: "shared", teacher: "shared", admin: "shared", parent: "shared" };
    const result = generateFileSet({
      idFormats: district.idFormats, schoolCount: 2,
      defaults: { counts: { ...counts, parentsPerStudent }, usernames }
    });
    if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
    const files = result.data.files;
    const parents = new Set(files["roles.csv"]!.rows
      .filter(row => row.role === "parent").map(row => row.userSourcedId));
    return files["users.csv"]!.rows.filter(user => !parents.has(user.sourcedId))
      .map(({ sourcedId, username }) => ({ sourcedId, username }));
  }
  expect(people(2)).toEqual(people(0));
});
