import { expect, it } from "vitest";
import { createOneRoster } from "@nicelion/oneroster";
import { restoreRevision, createDistrict, openDistrict, generateBaseline, type DistrictConfig, type Result } from "../src/index.js";

function unwrap<T>(result: Result<T>): T {
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  return result.data;
}

const config: DistrictConfig = {
  district: { name: "Lake", sourcedId: "001" },
  defaults: { counts: { students: 1, parentsPerStudent: 0, teachers: 0, admins: 0, courses: 1, classes: 1 } },
  idFormats: { student: { kind: "sequence", prefix: "s", padding: 3 } },
  schools: [{ name: "East" }, { name: "West", sourcedId: "003" }]
};

it("saves the complete bulk roster with resolved school identities and a deterministic root revision", () => {
  const source = unwrap(generateBaseline(config));
  expect(source).toMatchObject({
    revision: 0, parentId: null, ancestors: [],
    settings: { seed: 42, schools: [
      { sourcedId: "school-1", domain: "example.edu" }, { sourcedId: "003", name: "West" }
    ] },
    reservations: { "users.csv": ["s001", "s002"] }
  });
  expect(source.revisionId).toMatch(/^[a-f0-9]{64}$/);
  expect(unwrap(generateBaseline({ schools: config.schools, ...config })).revisionId).toBe(source.revisionId);
  expect(unwrap(generateBaseline({ ...config, seed: 7 })).revisionId).not.toBe(source.revisionId);
  const csv = createOneRoster({ version: "1.2" });
  const parsed = unwrap(csv.parse(unwrap(csv.write(source.roster, "zip"))));
  expect(Object.keys(parsed.files)).toHaveLength(7);
  expect(parsed.files["users.csv"]?.rows.map(user => user.sourcedId)).toEqual(["s001", "s002"]);
  expect(generateBaseline({ ...config, schoolCount: 2 })).toMatchObject({ valid: false });
});

it("isolates sessions and resumes the same user allocation from saved records", () => {
  const input = structuredClone(config);
  const district = unwrap(createDistrict(input));
  const saved = JSON.parse(JSON.stringify(district.current));
  const left = unwrap(openDistrict(saved));
  const right = unwrap(openDistrict(saved));
  input.schools![0]!.name = "Changed";
  saved.roster.files["users.csv"].rows.pop();
  saved.settings.schools[0].name = "Changed";
  expect(left.current).toStrictEqual(district.current);
  expect(right.current).toStrictEqual(left.current);
  expect(left.current.roster).not.toBe(right.current.roster);
  expect(() => left.current.reservations["users.csv"]!.pop()).toThrow();
  expect(() => { left.current.settings.schools[0]!.name = "Changed"; }).toThrow();
  expect(() => { left.current.roster.files["users.csv"]!.rows[0]!.givenName = "Changed"; }).toThrow();
  for (const session of [district, left, right, left]) {
    expect(unwrap(session.previewUserId("student", "003"))).toBe("s003");
  }
});

it("rejects inconsistent saved data with diagnostics and no usable session", () => {
  const source = unwrap(generateBaseline(config));
  const users = source.roster.files["users.csv"]!;
  for (const [input, path] of [
    [null, "$"],
    [{ ...source, revision: 1 }, "ancestors"],
    [{ ...source, parentId: source.revisionId }, "parentId"],
    [{ ...source, reservations: { ...source.reservations, "users.csv": [] } }, "reservations.users.csv"],
    [{ ...source, settings: {} }, "settings"],
    [{ ...source, roster: { files: { "users.csv": { ...users, mode: "delta" } } } }, "roster"],
    [{ ...source, roster: { files: { "users.csv": users } } }, "roster"],
    [{ ...source, roster: { ...source.roster, manifest: { "source.systemCode": "edited" } } }, "revisionId"]
  ] as const) {
    const result = openDistrict(input);
    expect(result).toMatchObject({ valid: false, diagnostics: [{ severity: "error", code: "invalid_snapshot", path }] });
    expect(result).not.toHaveProperty("data");
  }
});

it("refuses multi-district generation input at the lifecycle boundary", () => {
  expect(generateBaseline(JSON.parse('{"districts":[{},{}]}'))).toMatchObject({ valid: false });
});

it("rejects malformed saved bulk rows before rebuilding a revision's reservations", () => {
  const saved = unwrap(generateBaseline(config));
  const roster = JSON.parse(JSON.stringify(saved.roster));
  roster.files["users.csv"].rows = null;
  expect(restoreRevision(roster, saved.config)).toMatchObject({ valid: false });
});
