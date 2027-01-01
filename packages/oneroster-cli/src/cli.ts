#!/usr/bin/env node
import { realpathSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createOneRoster, type Diagnostic, type Mode } from "@nicelion/oneroster";
import {
  replayGenerationRecipe, runSimulation,
  generateFileSet, generateFileSetWithFamilyReports,
  type FileSetConfig,
  type DistrictConfig,
  type GeneratedDataFile
} from "@nicelion/oneroster-generator";

const oneRoster = createOneRoster({ version: "1.2" });

interface ParsedArgs {
  command?: string;
  positional: string[];
  flags: Record<string, string | boolean>;
}

/**
 * Run the OneRoster CLI programmatically.
 *
 * This is exported mainly for tests and embedded tooling. It returns the process
 * exit code instead of calling process.exit.
 *
 * @param argv CLI arguments without the node executable or script path.
 */
export async function runCli(argv = process.argv.slice(2)): Promise<number> {
  const parsed = parseArgs(argv);

  try {
    if (parsed.command === "replay") return await runReplay(parsed);
    if (parsed.command === "generate") {
      return await runGenerate(parsed);
    }
    if (parsed.command === "validate") {
      return await runValidate(parsed);
    }
    printUsage();
    return parsed.command ? 1 : 0;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

async function runReplay(parsed: ParsedArgs): Promise<number> {
  const fail = (code: string, message: string) => {
    console.log(JSON.stringify({ valid: false, passed: false, diagnostics: [{ severity: "error", code, message }] }));
    return 1;
  };
  const [path] = parsed.positional;
  const out = stringFlag(parsed, "out");
  if (!path || parsed.positional.length !== 1 || ("out" in parsed.flags && !out))
    return fail("invalid_arguments", "Use replay <simulation.json> [--out final.zip].");
  let input: unknown;
  try {
    input = JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    return error instanceof SyntaxError
      ? fail("invalid_json", "Supply a JSON simulation.")
      : fail("read_failed", "Could not read the simulation.");
  }
  const result = runSimulation(input);
  if (!result.valid) {
    console.log(JSON.stringify({ ...result, passed: false }));
    return 1;
  }
  const { steps, final, mismatches } = result.data;
  const passed = mismatches.length === 0;
  if (out && passed) {
    const zip = oneRoster.write(final.roster, "zip");
    if (!zip.valid) {
      console.log(JSON.stringify({ valid: false, passed: false, diagnostics: zip.diagnostics }));
      return 1;
    }
    try {
      await mkdir(dirname(out), { recursive: true });
      await writeFile(out, zip.data);
    } catch {
      return fail("write_failed", "Could not save the final ZIP.");
    }
  }
  console.log(JSON.stringify({
    valid: true, passed, diagnostics: result.diagnostics, mismatches, revisionId: final.revisionId,
    steps: steps.map(({ summary, resolvedOperations }) => ({ summary, resolvedOperations }))
  }));
  return passed ? 0 : 1;
}

async function runGenerate(parsed: ParsedArgs): Promise<number> {
  const out = stringFlag(parsed, "out");
  if (!out) {
    throw new Error("Missing required --out <path>");
  }

  if ("recipe" in parsed.flags) {
    const path = stringFlag(parsed, "recipe");
    if (!path || Object.keys(parsed.flags).some(key => key !== "recipe" && key !== "out")) {
      throw Error("Use --recipe <path> with --out only. Review changes before exporting a new recipe.");
    }
    if (resolve(path) === resolve(out)) throw Error("Choose a separate output path for the ZIP.");
    const text = await readFile(path, "utf8");
    let recipe: unknown;
    try { recipe = JSON.parse(text); }
    catch { throw Error("Invalid recipe JSON."); }
    const replay = replayGenerationRecipe(recipe);
    if (!replay.valid) {
      console.log(JSON.stringify(replay));
      return 1;
    }
    const zip = oneRoster.write(replay.data.exchange.roster, "zip");
    if (!zip.valid) {
      printDiagnostics(zip.diagnostics);
      return 1;
    }
    await mkdir(dirname(out), { recursive: true });
    await writeFile(out, zip.data);
    console.log(JSON.stringify({ valid: true, revisionId: replay.data.plan.revisionId, diagnostics: replay.diagnostics }));
    return 0;
  }

  const configPath = stringFlag(parsed, "config");
  const config = configPath ? JSON.parse(await readFile(configPath, "utf8")) : {};
  const report = stringFlag(parsed, "family-report");
  if ("family-report" in parsed.flags && !report) throw Error("--family-report requires a path");
  if (report && [out, configPath].some(path => path && resolve(path) === resolve(report)))
    throw Error("Choose a separate path for --family-report.");
  const generate = report ? generateFileSetWithFamilyReports : generateFileSet;
  const generated = generate(withFlags(config, parsed.flags), {
    mode: stringFlag(parsed, "mode") as Mode | undefined,
    files: listFlag(parsed.flags, "files")
  });
  if (!generated.valid) {
    for (const d of generated.diagnostics) console.error(`${d.severity} [${d.code}] ${d.path ?? ""}: ${d.message}`);
    return 1;
  }
  const data = generated.data;
  const result = oneRoster.write("roster" in data ? data.roster : data, "zip");
  printDiagnostics(result.diagnostics);
  if (!result.valid) return 1;

  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, result.data);
  if (report && "reports" in data) {
    await mkdir(dirname(report), { recursive: true });
    await writeFile(report, JSON.stringify(data.reports, null, 2) + "\n");
  }
  console.log(`Wrote ${out}`);
  return 0;
}

function withFlags(config: FileSetConfig, flags: ParsedArgs["flags"]): FileSetConfig {
  const seed = numberFlag(flags, "seed");
  const schoolCount = numberFlag(flags, "schools-per-district");
  const districtCount = numberFlag(flags, "districts");
  const familyMode = flags["family-mode"];
  if (familyMode !== undefined && familyMode !== "fixed" && familyMode !== "realistic" && familyMode !== "none") {
    throw Error("--family-mode requires realistic, fixed or none");
  }
  const preset = flags["family-preset"];
  if (preset !== undefined) {
    if (preset !== "complex" && preset !== "realistic" && preset !== "minimal")
      throw Error("--family-preset requires realistic, complex or minimal");
    if ((familyMode !== undefined && familyMode !== "realistic") || "parents-per-student" in flags)
      throw Error("--family-preset requires realistic mode without --parents-per-student");
  }
  const classSizePolicy = flags["class-size-policy"];
  const scheduleConflictPolicy = flags["schedule-conflict-policy"];
  const periodsPerDay = numberFlag(flags, "periods-per-day");
  const teacherCapacityPolicy = flags["teacher-capacity-policy"];
  const maxClassesPerTeacher = numberFlag(flags, "max-classes-per-teacher");
  for (const name of ["class-size-policy", "max-class-size", "courses-per-student", "teacher-capacity-policy", "max-classes-per-teacher", "periods-per-day", "schedule-conflict-policy"]) {
    if (flags[name] === true || flags[name] === "") throw Error(`--${name} requires a value`);
  }
  const maxClassSize = numberFlag(flags, "max-class-size");
  const coursesPerStudent = numberFlag(flags, "courses-per-student");
  const counts = Object.fromEntries(Object.entries({
    students: numberFlag(flags, "students-per-school"),
    teachers: numberFlag(flags, "teachers-per-school"),
    admins: numberFlag(flags, "admins-per-school"),
    parentsPerStudent: numberFlag(flags, "parents-per-student"),
    courses: numberFlag(flags, "courses-per-school"),
    classes: numberFlag(flags, "classes-per-school")
  }).filter(([, value]) => value !== undefined));

  function apply(district: DistrictConfig): DistrictConfig {
    if (!district || typeof district !== "object" || Array.isArray(district)) return district;
    const next = { ...district };
    if (preset === "minimal" || preset === "complex" || preset === "realistic")
      next.families = { ...district.families, mode: "realistic", preset };
    else if (familyMode === "fixed" || familyMode === "realistic" || familyMode === "none")
      next.families = { ...district.families, mode: familyMode };
    else if (counts.parentsPerStudent !== undefined) next.families = { mode: "fixed" };
    if (seed !== undefined) next.seed = seed;
    if (schoolCount !== undefined) next.schoolCount = schoolCount;
    const settings = Object.fromEntries(Object.entries({
      periodsPerDay, scheduleConflictPolicy, maxClassesPerTeacher, teacherCapacityPolicy, classSizePolicy, maxClassSize, coursesPerStudent
    }).filter(([, value]) => value !== undefined));
    if (Object.keys(settings).length || Object.keys(counts).length) {
      next.defaults = { ...district.defaults, ...settings };
      if (Object.keys(counts).length) next.defaults.counts = { ...district.defaults?.counts, ...counts };
    }
    return next;
  }
  if (config && typeof config === "object" && "districts" in config) {
    if (districtCount !== undefined) throw Error("Choose either districts or --districts.");
    return Array.isArray(config.districts) ? { ...config, districts: config.districts.map(apply) } : config;
  }
  const district = apply(config);
  if (districtCount === undefined) return district;
  if (!Number.isSafeInteger(districtCount) || districtCount < 1) throw Error("--districts requires a positive integer");
  return { districts: Array(districtCount).fill(district) };
}

async function runValidate(parsed: ParsedArgs): Promise<number> {
  const target = parsed.positional[0];
  if (!target) {
    throw new Error("Missing ZIP or directory path");
  }

  const result = oneRoster.validate(target);
  printDiagnostics(result.diagnostics);
  if (!result.valid) return 1;

  console.log("OneRoster dataset is valid");
  return 0;
}

function parseArgs(argv: string[]): ParsedArgs {
  const [command, ...rest] = argv;
  const flags: Record<string, string | boolean> = {};
  const positional: string[] = [];

  for (let index = 0; index < rest.length; index += 1) {
    const value = rest[index];
    if (!value) {
      continue;
    }
    if (value.startsWith("--")) {
      const [rawName, inlineValue] = value.slice(2).split("=", 2);
      if (!rawName) {
        continue;
      }
      if (inlineValue !== undefined) {
        flags[rawName] = inlineValue;
      } else {
        const next = rest[index + 1];
        if (next && !next.startsWith("--")) {
          flags[rawName] = next;
          index += 1;
        } else {
          flags[rawName] = true;
        }
      }
    } else {
      positional.push(value);
    }
  }

  return { command, positional, flags };
}

function listFlag(flags: Record<string, string | boolean>, name: string): GeneratedDataFile[] | undefined {
  const value = flags[name];
  if (typeof value !== "string") {
    return undefined;
  }
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean) as GeneratedDataFile[];
}

function stringFlag(parsed: Pick<ParsedArgs, "flags">, name: string): string | undefined {
  const value = parsed.flags[name];
  return typeof value === "string" ? value : undefined;
}

function numberFlag(flags: Record<string, string | boolean>, name: string): number | undefined {
  const value = flags[name];
  if (typeof value !== "string") {
    return undefined;
  }
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new Error(`--${name} must be a non-negative number`);
  }
  return parsed;
}

function printDiagnostics(diagnostics: Diagnostic[]) {
  for (const { severity, code, file, record, field, message } of diagnostics) {
    const location = [file, record === undefined ? undefined : `record ${record}`, field].filter(Boolean).join(":");
    console.error(`${severity} [${code}] ${location}: ${message}`);
  }
}

function printUsage() {
  console.log(`Usage:
  oneroster generate --out ./oneroster.zip [--config ./oneroster.config.json]
  oneroster generate --recipe ./recipe.json --out ./bulk.zip
  oneroster validate <zip-or-directory>
  oneroster replay <simulation.json> [--out ./final.zip]

Common generate flags:
  --family-report <path>   Save JSON settings and population comparisons by district
  --mode bulk|delta
  --files users,enrollments
  --seed 42
  --districts 1
  --schools-per-district 2
  --students-per-school 100
  --periods-per-day 8
  --schedule-conflict-policy add-periods|add-sections|skip|allow-conflicts|error
  --teachers-per-school 10
  --max-classes-per-teacher <positive integer>
  --teacher-capacity-policy error|overload|add-teachers|skip
  --admins-per-school 2
  --family-mode realistic|fixed|none
  --family-preset realistic|complex|minimal (selects realistic mode)
  --parents-per-student 2 (selects fixed mode)
  --courses-per-school 6
  --classes-per-school 12
  --max-class-size <positive integer>
  --class-size-policy error|overfill|add-sections|skip
  --courses-per-student <nonnegative integer>`);
}

function isCliEntryPoint(entryPath: string | undefined): boolean {
  if (!entryPath) {
    return false;
  }

  try {
    // Package managers can launch the executable through a symlink.
    return import.meta.url === pathToFileURL(realpathSync(entryPath)).href;
  } catch {
    return false;
  }
}

if (isCliEntryPoint(process.argv[1])) {
  runCli().then((exitCode) => {
    process.exitCode = exitCode;
  });
}
