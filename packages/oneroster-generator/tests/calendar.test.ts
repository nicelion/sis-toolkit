import { expect, it } from "vitest";
import { createOneRoster } from "@nicelion/oneroster";
import { generateFileSet, resolveConfig } from "../src/index.js";

const spring = { title: "Spring", startDate: "2028-01-05", endDate: "2028-06-01" };
const calendar = {
  title: "School Year", startDate: "2027-09-01", endDate: "2028-07-01", terms: [spring]
};

it("previews the default fall and derives a custom calendar's ending year", () => {
  expect(resolveConfig()).toMatchObject({ data: { calendar: {
    year: "2026", terms: [{ title: "Fall Term", startDate: "2025-08-01", endDate: "2025-12-20" }]
  } } });
  expect(resolveConfig({ calendar })).toMatchObject({ data: { calendar: { ...calendar, year: "2028" } } });
});

it.each([
  [{ ...spring, startDate: "2028-02-30" }, "startDate"],
  [{ ...spring, endDate: spring.startDate }, "endDate"],
  [{ ...spring, startDate: "2027-08-31" }, "startDate"],
  [{ ...spring, endDate: "2028-07-02" }, "endDate"]
])("locates invalid term dates before generation", (term, key) => {
  expect(resolveConfig({ calendar: { ...calendar, terms: [term] } })).toMatchObject({
    valid: false, diagnostics: [{ path: "calendar.terms[0]." + key }]
  });
});

const autumn = { title: "Autumn", startDate: "2027-09-01", endDate: "2027-12-20" };
const multi = { ...calendar, terms: [autumn, spring] };

it("diagnoses ambiguous and unknown term choices, allowing unscheduled courses", () => {
  expect(resolveConfig({ calendar: multi, schools: [{}] })).toMatchObject({
    valid: false, diagnostics: [{ code: "ambiguous_term", path: "schools[0].terms" }]
  });
  expect(resolveConfig({ calendar: multi, schools: [{ courses: [{ terms: ["Winter"] }] }] })).toMatchObject({
    valid: false, diagnostics: [{ code: "invalid_term", path: "schools[0].courses[0].terms[0]" }]
  });
  expect(resolveConfig({ calendar: multi, schools: [{ courses: [{ sections: 0 }] }] }).valid).toBe(true);
});

it.each([calendar, multi])("round-trips the selected class terms in CSV and ZIP", year => {
  const result = generateFileSet({
    calendar: { ...year, year: "2029" },
    defaults: { terms: ["Spring"] },
    schools: [{ courses: [{ sections: 1 }, { sections: 1, terms: year.terms.map(term => term.title) }] }]
  });
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  const binding = createOneRoster({ version: "1.2" });
  for (const written of [binding.write(result.data), binding.write(result.data, "zip")]) {
    if (!written.valid) throw Error(JSON.stringify(written.diagnostics));
    const parsed = binding.parse(written.data);
    if (!parsed.valid) throw Error(JSON.stringify(parsed.diagnostics));
    const files = parsed.data.files;
    const [parent, ...terms] = files["academicSessions.csv"]!.rows;
    expect(parent).toMatchObject({ title: "School Year", schoolYear: "2029" });
    expect(terms).toMatchObject(year.terms.map(term => ({ ...term, parentSourcedId: parent!.sourcedId })));
    expect(files["classes.csv"]!.rows.map(row => row.termSourcedIds)).toEqual([
      [terms.at(-1)!.sourcedId], terms.map(row => row.sourcedId)
    ]);
  }
});

it("allocates each named term across districts and resolves class choices in selection order", () => {
  const district = {
    calendar: multi,
    idFormats: { term: { kind: "sequence" as const, prefix: "T", start: 8 } },
    schools: [{ courses: [{ sections: 1, terms: ["Spring", "Autumn"] }] }]
  };
  const result = generateFileSet({ districts: [district, district] });
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  const files = result.data.files;
  expect(files["academicSessions.csv"]!.rows.filter(row => row.type === "term").map(row => row.sourcedId))
    .toEqual(["T8", "T9", "T10", "T11"]);
  expect(files["classes.csv"]!.rows.map(row => row.termSourcedIds))
    .toEqual([["T9", "T8"], ["T11", "T10"]]);
});
