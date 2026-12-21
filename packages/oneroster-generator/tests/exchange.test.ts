import { createOneRoster } from "@nicelion/oneroster";
import { expect, it } from "vitest";
import { listSchoolTemplates, resolveSchoolTemplate, generateBaseline, generateExchange, openDistrict, type Result, type Snapshot, type ExchangeProfile } from "../src/index.js";

function unwrap<T>(result: Result<T>) {
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  return result.data;
}

function inspect(snapshot: Snapshot, profile?: ExchangeProfile) {
  const binding = createOneRoster({ version: "1.2" });
  const exchange = unwrap(generateExchange(snapshot, profile));
  const parsed = unwrap(binding.parse(unwrap(binding.write(exchange.roster, "zip"))));
  expect(binding.validate(parsed).valid).toBe(true);
  return { files: parsed.files, trace: exchange.trace };
}

it("shares a persistent catalog course across schools without merging sections or changing the saved roster", () => {
  const saved = JSON.stringify(unwrap(generateBaseline({
    courseCatalog: [{ settingsId: 8, title: "Algebra" }],
    schools: ["North", "South"].map(name => ({
      name, counts: { students: 5 }, courses: [{ catalogId: 8, sections: 1 }], coursesPerStudent: 1
    }))
  })));
  const snapshot = unwrap(openDistrict(JSON.parse(saved))).current;
  const annual = inspect(snapshot);
  expect(annual.files["courses.csv"]!.rows.map(c => c.orgSourcedId)).toEqual(snapshot.config.schools!.map(s => s.sourcedId));
  const shared = inspect(snapshot, { courseOwner: "district", courseIdentity: "persistent" });
  const courses = shared.files["courses.csv"]!.rows;
  expect(courses).toHaveLength(1);
  expect(courses[0]!.orgSourcedId).toBe(snapshot.config.district!.sourcedId);
  expect(courses[0]!.schoolYearSourcedId).toBeUndefined();
  expect(shared.files["classes.csv"]!.rows.map(c => c.courseSourcedId)).toEqual(Array(2).fill(courses[0]!.sourcedId));
  expect(new Set(shared.files["classes.csv"]!.rows.map(c => c.sourcedId)).size).toBe(2);
  expect(shared.files["users.csv"]).toEqual(annual.files["users.csv"]);
  expect(shared.trace.filter(t => t.file === "courses.csv").map(t => t.exportedIds)).toEqual([[courses[0]!.sourcedId], [courses[0]!.sourcedId]]);
  expect(JSON.stringify(snapshot)).toEqual(saved);
  expect(generateExchange(snapshot, { host: "test" } as ExchangeProfile).valid).toBe(false);
});

it("exports four third grade homerooms independently of core subjects and specials", () => {
  const { school } = unwrap(resolveSchoolTemplate({
    settingsId: 1, template: "elementary", grades: ["03"], school: { classrooms: 4, classSize: 25 }
  }));
  const snapshot = unwrap(generateBaseline({ schools: [school] }));
  const both = inspect(snapshot).files;
  expect(both["classes.csv"]!.rows).toHaveLength(28);
  expect(both["enrollments.csv"]!.rows.filter(e => e.role === "student")).toHaveLength(700);
  const subjects = inspect(snapshot, { elementary: "subjects" }).files;
  expect(subjects["classes.csv"]!.rows).toHaveLength(24);
  const home = inspect(snapshot, { elementary: "homeroom", specials: false });
  const classes = home.files["classes.csv"]!.rows;
  expect(classes).toHaveLength(4);
  expect(classes.every(c => c.classType === "homeroom")).toBe(true);
  for (const file of ["courses.csv", "classes.csv"] as const) {
    const source = snapshot.roster.files[file]!.rows[0]!;
    const fields = file === "courses.csv" ? ["courseCode", "subjects", "subjectCodes"] : ["classCode", "subjects", "subjectCodes", "periods"];
    for (const exchange of [home, inspect(snapshot)]) {
      const trace = exchange.trace.find(t => t.file === file && t.exportedIds.length)!;
      const rows = exchange.files[file]!.rows.filter(r => trace.exportedIds.includes(r.sourcedId));
      expect(trace.omissions).toEqual(fields.filter(field => Reflect.get(source, field)?.length && rows.every(row => !Reflect.get(row, field)?.length)));
    }
  }
  const students = home.files["enrollments.csv"]!.rows.filter(e => e.role === "student");
  expect(new Set(students.map(e => e.userSourcedId)).size).toBe(100);
  expect(home.trace.filter(t => t.file === "classes.csv" && !t.exportedIds.length)).toHaveLength(20);
  expect(inspect(snapshot, { elementary: "homeroom" }).files["classes.csv"]!.rows).toHaveLength(12);
});

it.each(listSchoolTemplates())("exports $template classroom grades with homerooms", ({ template, grades }) => {
  const { school } = unwrap(resolveSchoolTemplate({
    template, settingsId: 1, grades: grades.length ? grades : ["05", "07"],
    school: { classrooms: 1, classSize: 3, students: 5 }
  }));
  const { files } = inspect(unwrap(generateBaseline({ schools: [school] })));
  expect(files["classes.csv"]!.rows.filter(c => c.classType === "homeroom")).toHaveLength(
    template === "custom" ? 1 : template === "middle" || template === "high" ? 0 : 6);
});

it("uses membership and term bounds, maps roles and periods, and traces optional omissions", () => {
  const snapshot = unwrap(generateBaseline({
    schools: [{ periodsPerDay: 1, coursesPerStudent: 1, courses: [{ title: "Music", sections: 1 }],
      counts: { students: 3, teachers: 1, admins: 1 } }]
  }));
  const { files } = inspect(snapshot, { periods: { "1": "Morning" }, roles: { siteAdministrator: "principal" }, metadata: true });
  const section = files["classes.csv"]!.rows[0]!;
  expect(section.periods).toEqual(["Morning"]);
  expect(section["metadata.sourceId"]).toBe(snapshot.roster.files["classes.csv"]!.rows[0]!.sourcedId);
  expect(files["roles.csv"]!.rows.find(r => r.role === "principal")).toMatchObject({
    beginDate: "2025-08-01", endDate: "2026-06-30"
  });
  expect(files["enrollments.csv"]!.rows[0]).toMatchObject({ beginDate: "2025-08-01", endDate: "2025-12-20" });
  const minimal = inspect(snapshot, { dates: false, periods: false });
  expect(minimal.files["roles.csv"]!.rows[0]!.beginDate).toBeUndefined();
  expect(minimal.files["enrollments.csv"]!.rows[0]!.endDate).toBeUndefined();
  expect(minimal.files["classes.csv"]!.rows[0]!.periods).toEqual([]);
  expect(minimal.files["classes.csv"]!.rows[0]!["metadata.sourceId"]).toBeUndefined();
  expect(minimal.trace.find(t => t.file === "classes.csv")!.omissions).toContain("periods");
});

it("renews sections annually, keeps persistent courses, and respects exclusions on a reopened baseline", () => {
  function saved(year: number) {
    const dates = { startDate: year + "-01-10", endDate: year + "-06-25" };
    const snapshot = unwrap(generateBaseline({
      calendar: { ...dates, terms: [{ title: "Spring", ...dates }] },
      schools: [{ counts: { students: 3 }, courses: [
        { settingsId: 10, title: "Music", sections: 1 },
        { settingsId: 11, title: "Art", sections: 1, includeInExport: false }
      ] }]
    }));
    expect(snapshot.roster.files["courses.csv"]!.rows).toHaveLength(2);
    return unwrap(openDistrict(JSON.parse(JSON.stringify(snapshot)))).current;
  }
  const before = saved(2025);
  const after = saved(2026);
  const annual = [before, after].map(s => inspect(s).files["courses.csv"]!.rows[0]!.sourcedId);
  expect(annual[0]).not.toBe(annual[1]);
  const persistent = [before, after].map(s => inspect(s, { courseIdentity: "persistent" }).files);
  expect(persistent[0]!["courses.csv"]!.rows).toMatchObject([{ title: "Music" }]);
  expect(persistent[0]!["courses.csv"]).toEqual(persistent[1]!["courses.csv"]);
  expect(persistent[0]!["classes.csv"]!.rows[0]!.sourcedId).not.toBe(persistent[1]!["classes.csv"]!.rows[0]!.sourcedId);
});
