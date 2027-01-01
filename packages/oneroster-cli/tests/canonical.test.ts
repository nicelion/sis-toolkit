import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { generateFileSet, resolveConfig } from "@nicelion/oneroster-generator";
import { createOneRoster } from "@nicelion/oneroster";
import { expect, it } from "vitest";
import { runCli } from "../src/cli.js";

it("publishes the same two-school records as the API's loose CSV files", async () => {
  const config = fileURLToPath(new URL("../../oneroster-generator/examples/two-schools.json", import.meta.url));
  const zip = join(await mkdtemp(join(tmpdir(), "oneroster-cli-")), "out.zip");
  expect(await runCli(["generate", "--config", config, "--out", zip])).toBe(0);
  const api = generateFileSet(JSON.parse(await readFile(config, "utf8")));
  if (!api.valid) throw Error(JSON.stringify(api.diagnostics));
  const binding = createOneRoster({ version: "1.2" });
  const loose = binding.write(api.data);
  if (!loose.valid) throw Error(JSON.stringify(loose.diagnostics));
  const first = binding.parse(zip);
  expect(first).toEqual(binding.parse(loose.data));
  const repeat = join(await mkdtemp(join(tmpdir(), "oneroster-cli-")), "repeat.zip");
  expect(await runCli(["generate", "--config", config, "--out", repeat])).toBe(0);
  expect(binding.parse(repeat)).toEqual(first);
});

it("preserves the mixed identity recipe in a ZIP", async () => {
  const config = fileURLToPath(new URL("../../oneroster-generator/examples/identity.json", import.meta.url));
  const zip = join(await mkdtemp(join(tmpdir(), "oneroster-cli-")), "ids.zip");
  expect(await runCli(["generate", "--config", config, "--out", zip])).toBe(0);
  const parsed = createOneRoster({ version: "1.2" }).parse(zip);
  if (!parsed.valid) throw Error(JSON.stringify(parsed.diagnostics));
  expect(parsed.data.files["users.csv"]?.rows.map(row => row.sourcedId)).toEqual([
    "391aee9f-3100-8374-90d9-6102e4c41f36", "T0007"
  ]);
  expect(parsed.data.files["classes.csv"]?.rows[0]).toMatchObject({ schoolSourcedId: "002", sourcedId: "LD-N-2026-1" });
});

it("rejects ambiguous class terms before writing and accepts explicit selections", async () => {
  const dir = await mkdtemp(join(tmpdir(), "oneroster-calendar-"));
  const path = join(dir, "calendar.json");
  const zip = join(dir, "out.zip");
  const args = ["generate", "--config", path, "--out", zip];
  const calendar = { terms: [
    { title: "Fall", startDate: "2025-08-01", endDate: "2025-12-20" },
    { title: "Spring", startDate: "2026-01-09", endDate: "2026-06-30" }
  ] };
  await writeFile(path, JSON.stringify({ calendar }));
  expect(await runCli(args)).toBe(1);
  await expect(readFile(zip)).rejects.toMatchObject({ code: "ENOENT" });
  await writeFile(path, JSON.stringify({ calendar, defaults: { terms: ["Spring"] } }));
  expect(await runCli(args)).toBe(0);
  const parsed = createOneRoster({ version: "1.2" }).parse(zip);
  if (!parsed.valid) throw Error(JSON.stringify(parsed.diagnostics));
  const files = parsed.data.files;
  const spring = files["academicSessions.csv"]!.rows.find(row => row.title === "Spring")!;
  expect(files["classes.csv"]!.rows[0]!.termSourcedIds).toEqual([spring.sourcedId]);
});

it("publishes the previewed sections against the same course IDs as the API", async () => {
  const dir = await mkdtemp(join(tmpdir(), "oneroster-courses-"));
  const path = join(dir, "courses.json");
  const zip = join(dir, "out.zip");
  const config = { schools: [{ counts: { classes: 5 }, courses: [
    { title: "Robotics", subjects: ["Science"] }, { sections: 4 }
  ] }] };
  await writeFile(path, JSON.stringify(config));
  expect(await runCli(["generate", "--config", path, "--out", zip])).toBe(0);
  const preview = resolveConfig(config);
  const api = generateFileSet(config);
  if (!preview.valid || !api.valid) throw Error(JSON.stringify([...preview.diagnostics, ...api.diagnostics]));
  const binding = createOneRoster({ version: "1.2" });
  const csv = binding.write(api.data);
  const parsed = binding.parse(zip);
  if (!csv.valid || !parsed.valid) throw Error(JSON.stringify([...csv.diagnostics, ...parsed.diagnostics]));
  expect(parsed).toEqual(binding.parse(csv.data));
  const classes = parsed.data.files["classes.csv"]!.rows;
  const school = preview.data.schools[0]!;
  expect(classes).toHaveLength(school.counts.classes);
  expect(school.counts.classes).toBe(7);
  expect(parsed.data.files["courses.csv"]!.rows.map(course =>
    classes.filter(row => row.courseSourcedId === course.sourcedId).length
  )).toEqual([3, 4]);
});

it("rejects superseded configuration shapes before writing", async () => {
  const dir = await mkdtemp(join(tmpdir(), "oneroster-cli-"));
  const path = join(dir, "legacy.json");
  const zip = join(dir, "out.zip");
  await writeFile(path, JSON.stringify({ counts: { studentsPerSchool: 1 } }));
  expect(await runCli(["generate", "--config", path, "--out", zip])).toBe(1);
  await expect(readFile(zip)).rejects.toMatchObject({ code: "ENOENT" });
});

it("passes class size policy and course load flags through to the generator", async () => {
  const dir = await mkdtemp(join(tmpdir(), "oneroster-capacity-"));
  const path = join(dir, "school.json");
  const zip = join(dir, "out.zip");
  await writeFile(path, JSON.stringify({ schools: [{ courses: [{ title: "Maps" }, { title: "Art" }] }] }));
  const args = ["generate", "--config", path, "--out", zip, "--students-per-school", "11",
    "--classes-per-school", "2", "--max-class-size", "3", "--courses-per-student", "1"];
  expect(await runCli(args)).toBe(1);
  expect(await runCli([...args, "--class-size-policy", "add-sections"])).toBe(0);
  const result = createOneRoster({ version: "1.2" }).parse(zip);
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  const files = result.data.files;
  const students = files["enrollments.csv"]!.rows.filter(row => row.role === "student");
  expect(students).toHaveLength(11);
  expect(files["classes.csv"]!.rows).toHaveLength(4);
  for (const c of files["classes.csv"]!.rows) {
    expect(students.filter(row => row.classSourcedId === c.sourcedId).length).toBeLessThanOrEqual(3);
  }
});

it("adds teachers for the final section count using CLI staffing defaults", async () => {
  const zip = join(await mkdtemp(join(tmpdir(), "oneroster-cli-")), "staffing.zip");
  expect(await runCli(["generate", "--schools-per-district", "1", "--teachers-per-school", "2",
    "--courses-per-school", "2", "--classes-per-school", "8", "--max-classes-per-teacher", "2",
    "--teacher-capacity-policy", "add-teachers", "--out", zip])).toBe(0);
  const parsed = createOneRoster({ version: "1.2" }).parse(zip);
  if (!parsed.valid) throw Error(JSON.stringify(parsed.diagnostics));
  const teachers = parsed.data.files["enrollments.csv"]!.rows.filter(row => row.role === "teacher");
  const ids = new Set(teachers.map(row => row.userSourcedId));
  expect([...ids].map(id => teachers.filter(row => row.userSourcedId === id).length)).toEqual([2, 2, 2, 2]);
});

it("applies the day length and student conflict policy before writing a ZIP", async () => {
  const dir = await mkdtemp(join(tmpdir(), "oneroster-cli-"));
  const file = join(dir, "day.json");
  const zip = join(dir, "day.zip");
  await writeFile(file, JSON.stringify({
    schools: [{ counts: { teachers: 2, students: 1 }, courses: [
      { title: "History", sections: 1 }, { title: "Math", sections: 1 }
    ] }]
  }));
  const args = ["generate", "--config", file, "--out", zip, "--periods-per-day", "1", "--schedule-conflict-policy"];
  expect(await runCli([...args, "error"])).not.toBe(0);
  expect(await runCli([...args, "skip"])).toBe(0);
  const parsed = createOneRoster({ version: "1.2" }).parse(zip);
  if (!parsed.valid) throw Error(JSON.stringify(parsed.diagnostics));
  expect(parsed.data.files["classes.csv"]!.rows.map(c => c.periods)).toEqual([["1"], ["1"]]);
  expect(parsed.data.files["enrollments.csv"]!.rows.filter(e => e.role === "student")).toHaveLength(1);
});
