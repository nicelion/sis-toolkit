import { expect, it } from "vitest";
import { createOneRoster } from "@nicelion/oneroster";
import { createDistrict, importBaseline, restoreRevision, createRecords, generateStudents, openDistrict, type Result } from "../src/index.js";

function unwrap<T>(result: Result<T>): T {
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  return result.data;
}

const config = { schools: [{ sourcedId: "east", counts: {
  students: 2, teachers: 1, parentsPerStudent: 1, admins: 0, classes: 1, courses: 1
} }] };
const dates = { effectiveDate: "2025-10-02", modifiedAt: "2025-10-02T12:00:00.000Z" };
const remove = { kind: "delete", file: "users.csv", sourcedId: "student-1" } as const;

it("previews student dependencies, commits complete removals and reserves IDs after resume", () => {
  const session = unwrap(createDistrict(config));
  const source = session.current;
  const preview = unwrap(session.preview({ ...dates, operations: [remove] }));
  expect(session.current).toBe(source);
  expect(preview.summary).toMatchObject({
    "users.csv": { removed: 1, updated: 1, unchanged: 3 },
    "roles.csv": { removed: 1 }, "enrollments.csv": { removed: 1 }
  });
  expect(preview.changes.find(c => c.sourcedId === "parent-1")).toMatchObject({
    before: { agentSourcedIds: ["student-1"] }, after: { agentSourcedIds: [] }
  });
  const saved = unwrap(session.commit(preview));
  expect(saved.deletions).toHaveLength(3);
  for (const file of ["users.csv", "roles.csv", "enrollments.csv"] as const) {
    const row = source.roster.files[file]!.rows.find(row =>
      ("userSourcedId" in row ? row.userSourcedId : row.sourcedId) === "student-1")!;
    expect(preview.changes).toContainEqual({ file, sourcedId: row.sourcedId, before: row });
    expect(saved.deletions).toContainEqual({
      file, sourcedId: row.sourcedId, row, sourceRevisionId: source.revisionId, modifiedAt: dates.modifiedAt
    });
    expect(saved.reservations[file]).toContain(row.sourcedId);
  }
  const csv = createOneRoster({ version: "1.2" });
  const parsed = unwrap(csv.parse(unwrap(csv.write(saved.roster, "zip"))));
  expect(parsed.files["users.csv"]!.rows.map(row => row.sourcedId)).not.toContain("student-1");
  const resumed = unwrap(openDistrict(JSON.parse(JSON.stringify(saved)))).current;
  expect(createRecords(resumed, generateStudents({
    school: "east", count: 1, overrides: [{ index: 0, sourcedId: "student-1" }]
  }))).toMatchObject({ valid: false, diagnostics: [{ code: "conflicting_input" }] });
});

it("refuses dangling imported references atomically and preserves unrelated files and final rows", () => {
  const roster = structuredClone(unwrap(createDistrict(config)).current.roster);
  roster.files["demographics.csv"] = { mode: "bulk", rows: [
    { sourcedId: "student-2", "metadata.example": "01" }
  ] };
  const session = unwrap(openDistrict(unwrap(importBaseline(roster, {}))));
  const source = session.current;
  const access = { kind: "access", userId: "student-1", enabledUser: "false" } as const;
  const failure = session.apply({ ...dates, operations: [access, { ...remove, sourcedId: "student-2" }] });
  expect(failure).toMatchObject({ valid: false, diagnostics: [
    { code: "missing_reference", file: "demographics.csv", operationIndex: 1 }
  ] });
  expect(session.current).toBe(source);
  const saved = unwrap(session.apply({ ...dates, operations: [access, remove] }));
  expect(saved.roster.files["demographics.csv"]).toEqual(roster.files["demographics.csv"]);
  expect(saved.deletions?.find(fact => fact.file === "users.csv")?.row)
    .toMatchObject({ enabledUser: false, agentSourcedIds: ["parent-1"] });
});

it("cascades course removals to classes and their enrollments, retaining people and assignments", () => {
  const session = unwrap(createDistrict(config));
  const source = session.current;
  const course = source.roster.files["courses.csv"]!.rows[0]!;
  const saved = unwrap(session.apply({ ...dates, operations: [
    { kind: "delete", file: "courses.csv", sourcedId: course.sourcedId }
  ] }));
  for (const file of ["courses.csv", "classes.csv", "enrollments.csv"] as const) {
    expect(saved.roster.files[file]).toBeUndefined();
    expect(saved.deletions?.filter(fact => fact.file === file).map(fact => fact.row))
      .toEqual(source.roster.files[file]!.rows);
  }
  expect(saved.roster.files["users.csv"]).toEqual(source.roster.files["users.csv"]);
  expect(saved.roster.files["roles.csv"]).toEqual(source.roster.files["roles.csv"]);
});

it("clears optional year links, then removes a class when its only term is deleted", () => {
  const session = unwrap(createDistrict(config));
  const sessions = session.current.roster.files["academicSessions.csv"]!.rows;
  const year = sessions.find(row => row.type === "schoolYear")!;
  const term = sessions.find(row => row.type === "term")!;
  const step = (sourcedId: string) => session.apply({ ...dates, operations: [
    { kind: "delete", file: "academicSessions.csv", sourcedId }
  ] });
  const saved = unwrap(step(year.sourcedId));
  expect(saved.roster.files["academicSessions.csv"]!.rows[0]).not.toHaveProperty("parentSourcedId");
  expect(saved.roster.files["courses.csv"]!.rows[0]).not.toHaveProperty("schoolYearSourcedId");
  expect(saved.roster.files["classes.csv"]!.rows).toHaveLength(1);
  const later = unwrap(step(term.sourcedId));
  expect(later.roster.files["classes.csv"]).toBeUndefined();
  expect(later.deletions?.map(row => row.sourceRevisionId)).toContain(saved.revisionId);
  expect(later.deletions?.[0]?.row).toEqual(year);
});

it("protects district scope and users' last roles, and removes an empty school with its schedule", () => {
  const session = unwrap(createDistrict({ schools: [...config.schools, {
    sourcedId: "west", counts: { students: 0, teachers: 0, admins: 0, classes: 2, courses: 1 }
  }] }));
  const source = session.current;
  const step = (sourcedId: string) => session.apply({ ...dates, operations: [
    { kind: "delete", file: "orgs.csv", sourcedId }
  ] });
  expect(step(source.settings.district!.sourcedId!)).toMatchObject({
    valid: false, diagnostics: [{ code: "district_scope" }]
  });
  expect(step("east")).toMatchObject({ valid: false, diagnostics: expect.arrayContaining([
    expect.objectContaining({ code: "missing_role", file: "users.csv" })
  ]) });
  expect(session.current).toBe(source);
  const saved = unwrap(step("west"));
  expect(saved.settings.schools.map(school => school.sourcedId)).toEqual(["east"]);
  expect(saved.roster.files["classes.csv"]!.rows).toHaveLength(1);
  expect(saved.deletions).toHaveLength(4);
});

it("rejects an archived successor that resurrects explicitly retired IDs", () => {
  const session = unwrap(createDistrict(config));
  const source = session.current;
  const previous = unwrap(session.apply({ ...dates, operations: [remove] }));
  expect(restoreRevision(source.roster, source.config, { previous, ...dates }))
    .toMatchObject({ valid: false, diagnostics: [{ code: "invalid_snapshot", path: "deletions" }] });
});
