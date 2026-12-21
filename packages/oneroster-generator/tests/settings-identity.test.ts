import { createOneRoster } from "@nicelion/oneroster";
import { expect, it } from "vitest";
import { identifySettings, generateBaseline, generateFileSet, openDistrict, type DistrictConfig, type Result } from "../src/index.js";

function unwrap<T>(result: Result<T>) {
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  return result.data;
}

const fixture: DistrictConfig = {
  seed: 719, calendar: { startDate: "2025-08-01", endDate: "2026-06-30" },
  defaults: { counts: { students: 12, teachers: 3 }, coursesPerStudent: 1 },
  schools: [
    { name: "North", sourcedId: "007", courses: [{ title: "Art", sections: 2 }, { title: "Math", sections: 2 }],
      overrides: { students: [{ index: 0, sourcedId: "fixed", enrollments: [{ courseIndex: 1, sectionIndex: 1 }] }] } },
    { name: "South", courses: [{ title: "History" }, { title: "Music" }] }
  ]
};

it("retains settings identities in a student-driven baseline without changing legacy records", () => {
  const baseline = unwrap(generateBaseline(fixture));
  expect(baseline.config.schools).toMatchObject([
    { settingsId: 0, sourcedId: "007", courses: [{ settingsId: 0 }, { settingsId: 1 }] },
    { settingsId: 1 }
  ]);
  expect(baseline.roster).toEqual(unwrap(generateFileSet(fixture)));
  expect(unwrap(openDistrict(JSON.parse(JSON.stringify(baseline)))).current).toEqual(baseline);
});

it("replays the same families, enrollments, teaching and periods after display edits", () => {
  const config = unwrap(identifySettings(fixture));
  const first = unwrap(generateBaseline(config));
  config.schools!.reverse();
  const north = config.schools![1]!;
  north.courses!.reverse();
  expect(unwrap(generateBaseline(config))).toEqual(first);
  north.name = "New North";
  north.courses![0]!.title = "Calculus";
  const edited = unwrap(generateBaseline(config));
  expect(edited.families).toEqual(first.families);
  for (const file of ["users.csv", "roles.csv", "enrollments.csv"] as const) {
    expect(edited.roster.files[file]).toEqual(first.roster.files[file]);
  }
  expect(edited.roster.files["orgs.csv"]!.rows[1]).toMatchObject({ name: "New North", sourcedId: "007" });
  expect(edited.settings.schools[0]!.courses[1]).toMatchObject({ settingsId: 1, title: "Calculus" });
});

it("rejects ambiguous identities and removed assignment targets instead of silently retargeting", () => {
  expect(identifySettings({ schools: [{ settingsId: 7 }, { settingsId: 7 }] })).toMatchObject({
    valid: false, diagnostics: [{ path: "schools[1].settingsId" }]
  });
  const config = unwrap(identifySettings(fixture));
  const courses = config.schools![0]!.courses!;
  courses.splice(1, 1, { settingsId: 10, title: "Gym", sections: 2 });
  expect(generateBaseline(config)).toMatchObject({ valid: false, diagnostics: [{
    path: "schools[0].overrides.students[0].enrollments[0].courseSettingsId"
  }] });
});

it("keeps a school's choices when another school is removed, including the parsed ZIP", () => {
  const config = unwrap(identifySettings(fixture));
  const south = config.schools![1]!;
  south.sourcedId = "south";
  south.overrides = {
    students: Array.from({ length: 12 }, (_, index) => ({ index, sourcedId: "s" + index })),
    teachers: Array.from({ length: 3 }, (_, index) => ({ index, sourcedId: "t" + index }))
  };
  function assignments(input: DistrictConfig) {
    const roster = unwrap(generateBaseline(input)).roster;
    const csv = createOneRoster({ version: "1.2" });
    const zip = csv.write(roster, "zip");
    if (!zip.valid) throw Error(JSON.stringify(zip.diagnostics));
    const parsed = csv.parse(zip.data);
    if (!parsed.valid) throw Error(JSON.stringify(parsed.diagnostics));
    const files = parsed.data.files;
    return files["classes.csv"]!.rows.filter(c => c.schoolSourcedId === "south").map(c => ({
      title: c.title, periods: c.periods,
      members: files["enrollments.csv"]!.rows.filter(e => e.classSourcedId === c.sourcedId).map(e => e.userSourcedId)
    }));
  }
  expect(assignments({ ...config, schools: [south] })).toEqual(assignments(config));
});

it("can scope names to the school so changing staff counts leaves another school's people intact", () => {
  const config = unwrap(identifySettings(fixture));
  config.nameScope = "school";
  config.families = { mode: "fixed" };
  const names = () => unwrap(generateFileSet(config)).files["users.csv"]!.rows
    .filter(user => user.primaryOrgSourcedId === "school-2").map(user => user.givenName);
  const before = names();
  expect(before.length).toBeGreaterThan(12);
  config.schools![0]!.counts = { admins: 9 };
  expect(names()).toEqual(before);
});
