import { expect, it } from "vitest";
import { createOneRoster } from "@nicelion/oneroster";
import { createDistrict, generateParents, generateStaff, generateStudents, type Result } from "../src/index.js";

function unwrap<T>(result: Result<T>) {
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  return result.data;
}

const dates = { effectiveDate: "2025-10-01", modifiedAt: "2025-10-01T12:00:00.000Z" };
const school = "east";
const name = { index: 0, givenName: "Alex", familyName: "Lee" };

it("reserves names across the saved roster and arrivals, and rolls back an ineligible batch", () => {
  const district = unwrap(createDistrict({ schools: [{
    sourcedId: school, overrides: { students: [name] },
    counts: { students: 1, parentsPerStudent: 0, teachers: 0, admins: 0, classes: 1 },
    emails: { student: "{firstName}@east.test" }, usernames: { student: "{lastName}" }
  }] }));
  const before = district.current;
  const twins = generateStudents({ school, count: 2, overrides: [name, { ...name, index: 1 }] });
  const aide = generateStaff({ school, count: 1, role: "aide", classIds: ["class-1-1"] });
  for (const operation of [
    { ...twins, grade: "08" }, { ...twins, school: "missing" }, generateStaff({ ...aide, role: "counselor" })
  ]) {
    expect(district.apply({ ...dates, operations: [twins, operation] })).toMatchObject({
      valid: false, diagnostics: [expect.objectContaining({ operationIndex: 1 })]
    });
    expect(district.current).toBe(before);
  }
  const parent = generateParents({ school, count: 1, studentIds: ["student-2", "student-3"] });
  const preview = unwrap(district.preview({ ...dates, operations: [twins, parent, aide] }));
  expect(preview.createdIds.map(ids => ids["users.csv"])).toEqual([
    ["student-2", "student-3"], ["parent-1"], ["admin-1"]
  ]);
  const csv = createOneRoster({ version: "1.2" });
  const roster = unwrap(district.commit(preview)).roster;
  const files = unwrap(csv.parse(unwrap(csv.write(roster, "zip")))).files;
  expect(files["users.csv"]!.rows).toMatchObject([
    { username: "lee", email: "alex@east.test" },
    { username: "lee2", email: "alex2@east.test", agentSourcedIds: ["parent-1"] },
    { username: "lee3", email: "alex3@east.test", agentSourcedIds: ["parent-1"] },
    { agentSourcedIds: ["student-2", "student-3"] }, { sourcedId: "admin-1" }
  ]);
  expect(files["enrollments.csv"]!.rows.slice(1)).toMatchObject([
    { userSourcedId: "admin-1", role: "ext:aide", beginDate: dates.effectiveDate }
  ]);
});
