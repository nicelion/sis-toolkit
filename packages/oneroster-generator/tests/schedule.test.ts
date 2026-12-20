import { expect, it } from "vitest";
import { createOneRoster } from "@nicelion/oneroster";
import { createDistrict, openDistrict, type Result } from "../src/index.js";

function unwrap<T>(result: Result<T>) {
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  return result.data;
}

const dates = { effectiveDate: "2026-07-01", modifiedAt: "2026-07-01T00:00:00.000Z" };
const year = {
  kind: "create-school-year", title: "Next", startDate: "2026-08-01", endDate: "2027-06-30",
  terms: [
    { title: "Autumn", startDate: "2026-09-01", endDate: "2026-12-01" },
    { title: "Spring", startDate: "2027-01-01", endDate: "2027-06-01" }
  ]
} as const;
function district() {
  return unwrap(createDistrict({
    idFormats: { class: { kind: "template", template: "section-{year}-{sequence}" } },
    schools: [{ courses: [{ title: "Algebra", subjects: ["Math"], sections: 2 }], counts: { students: 2 } }]
  }));
}

it("adds only the dated year and terms and reopens them as one revision", () => {
  const session = district();
  const preview = unwrap(session.preview({ ...dates, operations: [year] }));
  expect(preview.changes).toHaveLength(3);
  const [parent, ...terms] = preview.createdIds[0]!["academicSessions.csv"]!;
  const saved = unwrap(openDistrict(unwrap(session.commit(preview)))).current;
  expect(saved.roster.files["academicSessions.csv"]!.rows.slice(-3)).toMatchObject([
    { sourcedId: parent, type: "schoolYear", title: "Next", schoolYear: "2027" },
    ...year.terms.map((term, i) => ({ ...term, sourcedId: terms[i], type: "term", parentSourcedId: parent }))
  ]);
});

it("rejects out-of-range terms and ambiguous calendars atomically", () => {
  const session = district();
  const before = session.current;
  for (const operations of [
    [{ ...year, terms: [{ ...year.terms[0], startDate: "2026-07-01" }] }],
    [{ ...year, endDate: year.startDate }],
    [{ ...year, terms: [] }],
    [year, year]
  ]) {
    expect(session.apply({ ...dates, operations })).toMatchObject({ valid: false });
    expect(session.current).toBe(before);
  }
});

it("maps sections to fresh terms and replays the saved IDs without moving people", () => {
  const session = district();
  const before = session.current.roster.files;
  const [source, term] = before["academicSessions.csv"]!.rows;
  const copy = {
    kind: "copy-class-schedule", sourceYearId: source!.sourcedId,
    destination: { kind: "created", termMappings: [{ sourceTermId: term!.sourcedId, destinationTerms: [1, 0] }] }
  } as const;
  const preview = unwrap(session.preview({ ...dates, operations: [year, copy] }));
  const [yearId, autumn, spring] = preview.createdIds[0]!["academicSessions.csv"]!;
  const [courseId] = preview.createdIds[1]!["courses.csv"]!;
  expect(preview.resolvedOperations[1]).toEqual({
    ...copy, destination: { kind: "saved", yearId, termMappings: [
      { sourceTermId: term!.sourcedId, destinationTerms: [spring, autumn] }
    ] }
  });
  expect(unwrap(session.preview({ ...dates, operations: preview.resolvedOperations })).snapshot).toEqual(preview.snapshot);
  expect(preview.changes).toHaveLength(6);
  const csv = createOneRoster({ version: "1.2" });
  const parsed = unwrap(csv.parse(unwrap(csv.write(preview.snapshot.roster, "zip")))).files;
  expect(parsed["courses.csv"]!.rows.at(-1)).toMatchObject({
    ...before["courses.csv"]!.rows[0], schoolYearSourcedId: yearId, sourcedId: courseId
  });
  expect(parsed["classes.csv"]!.rows.slice(-2)).toMatchObject(before["classes.csv"]!.rows.map((old, i) => ({
    ...old, sourcedId: "section-2027-" + (i + 1), courseSourcedId: courseId, termSourcedIds: [spring, autumn]
  })));
  for (const file of ["users.csv", "roles.csv", "enrollments.csv"] as const)
    expect(preview.snapshot.roster.files[file]).toEqual(before[file]);
});

it("rejects same-year copies, mismatched term references and empty schedules", () => {
  const session = district();
  const [source, term] = session.current.roster.files["academicSessions.csv"]!.rows;
  const saved = unwrap(session.apply({ ...dates, operations: [year] }));
  const [target, autumn] = saved.roster.files["academicSessions.csv"]!.rows.slice(-3);
  for (const [from, sourceTerm, to, destTerm] of [
    [source, term, source, term],
    [source, autumn, target, autumn],
    [source, term, target, term],
    [target, autumn, source, term]
  ]) {
    const result = session.apply({ ...dates, operations: [{
      kind: "copy-class-schedule", sourceYearId: from!.sourcedId,
      destination: { kind: "saved", yearId: to!.sourcedId, termMappings: [
        { sourceTermId: sourceTerm!.sourcedId, destinationTerms: [destTerm!.sourcedId] }
      ] }
    }] });
    expect(result).toMatchObject({ valid: false, diagnostics: [{ operationIndex: 0 }] });
    expect(session.current).toBe(saved);
  }
});

it("uses configured prefixes throughout a rollover", () => {
  const session = unwrap(createDistrict({
    idPrefixes: { schoolYear: "yr", term: "semester", course: "subject", class: "section" },
    schools: [{ counts: { courses: 1, classes: 1 } }]
  }));
  const [source, term] = session.current.roster.files["academicSessions.csv"]!.rows;
  const preview = unwrap(session.preview({ ...dates, operations: [year, {
    kind: "copy-class-schedule", sourceYearId: source!.sourcedId,
    destination: { kind: "created", termMappings: [{ sourceTermId: term!.sourcedId, destinationTerms: [0] }] }
  }] }));
  expect(preview.createdIds).toMatchObject([
    { "academicSessions.csv": ["yr-2027", "semester-2027-1", "semester-2027-2"] },
    { "courses.csv": ["subject-2027-1"], "classes.csv": ["section-2027-1"] }
  ]);
});
