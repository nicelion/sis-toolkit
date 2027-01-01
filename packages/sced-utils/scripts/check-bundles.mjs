import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { build } from "esbuild";

const packageDir = fileURLToPath(new URL("..", import.meta.url));
const packageName = "@nicelion/sced-utils";
const fixtures = [
  {
    name: "Subject lookup",
    entry: "",
    importName: "getSubjectArea",
    expression: "getSubjectArea(code)",
    courses: 0,
    subjectModules: 0,
  },
  {
    name: "Single course",
    entry: "/courses/01",
    importName: "course01001",
    expression: "course01001",
    courses: 1,
    subjectModules: 1,
  },
  {
    name: "English course lookup",
    entry: "/courses/01",
    importName: "getCourse",
    expression: "getCourse(code)",
    courses: 101,
    subjectModules: 1,
  },
  {
    name: "All-course lookup",
    entry: "/courses/all",
    importName: "getCourse",
    expression: "getCourse(code)",
    courses: 1791,
    subjectModules: 24,
  },
];

const consumerDir = mkdtempSync(join(tmpdir(), "sced-utils-"));
try {
  execFileSync("pnpm", ["pack", "--pack-destination", consumerDir], { cwd: packageDir });
  const archive = readdirSync(consumerDir).find((name) => name.endsWith(".tgz"));
  assert.ok(archive, "pnpm pack must create an archive");
  const installedPackage = join(consumerDir, "node_modules", packageName);
  mkdirSync(installedPackage, { recursive: true });
  execFileSync("tar", ["-xzf", join(consumerDir, archive), "-C", installedPackage, "--strip-components", "1"], {
    stdio: "pipe",
  });

  const consumerSource = `
import assert from "node:assert/strict";
import { getSubjectArea, scedVersion } from "${packageName}";
import { course01001, getCourse as getEnglishCourse } from "${packageName}/courses/01";
import { getCourse } from "${packageName}/courses/all";

assert.equal(scedVersion, "13.0");
assert.equal(getSubjectArea("01001")?.name, "English Language and Literature");
assert.equal(course01001.title, "English/Language Arts I (9th grade)");
assert.equal(getEnglishCourse("01001"), course01001);
assert.equal(getCourse("01001"), course01001);
assert.equal(getCourse("02052")?.title, "Algebra I");
`;
  execFileSync(process.execPath, ["--input-type=module", "--eval", consumerSource], { cwd: consumerDir, stdio: "inherit" });

  const typesFixture = join(consumerDir, "consumer.mts");
  writeFileSync(typesFixture, `
import { getSubjectArea, type Course, type SubjectArea } from "${packageName}";
import { course01001, getCourse as getEnglishCourse } from "${packageName}/courses/01";
import { getCourse } from "${packageName}/courses/all";

export const area: SubjectArea | undefined = getSubjectArea("01");
export const course: Course = course01001;
export const english: Course | undefined = getEnglishCourse("01001");
export const anyCourse: Course | undefined = getCourse("02052");
`);
  execFileSync("pnpm", ["exec", "tsc", "--strict", "--module", "nodenext", "--noEmit", typesFixture], {
    cwd: packageDir,
    stdio: "inherit",
  });

  const measurements = [];
  for (const fixture of fixtures) {
    const { metafile, outputFiles: [output] } = await build({
      absWorkingDir: consumerDir,
      stdin: {
        contents: `import { ${fixture.importName} } from "${packageName}${fixture.entry}";
console.log(${fixture.expression});`,
        resolveDir: consumerDir,
      },
      bundle: true,
      minify: true,
      format: "esm",
      platform: "browser",
      metafile: true,
      write: false,
    });

    // The generated records use quoted five-digit codes even when minification removes object keys.
    const retainedCodes = new Set([...output.text.matchAll(/"([0-9]{5})"/g)].map((match) => match[1]));
    const bundledInputs = Object.values(metafile.outputs)[0].inputs;
    const subjects = Object.entries(bundledInputs)
      .filter(([path, input]) => /\/dist\/courses\/\d{2}\.js$/.test(path) && input.bytesInOutput > 0);
    assert.equal(retainedCodes.size, fixture.courses, `${fixture.name} retained course records`);
    assert.equal(subjects.length, fixture.subjectModules, `${fixture.name} bundled subject modules`);
    if (fixture.name === "Single course") {
      assert.deepEqual([...retainedCodes], ["01001"]);
      assert.ok(!Object.keys(bundledInputs).some((path) => path.endsWith("/course-lookup.js")));
    }
    if (fixture.name === "English course lookup") {
      assert.ok([...retainedCodes].every((code) => code.startsWith("01")));
    }
    measurements.push({
      Import: fixture.name,
      Courses: retainedCodes.size,
      "Minified bytes": output.contents.byteLength,
      "Gzipped bytes": gzipSync(output.contents).byteLength,
    });
  }
  console.table(measurements);
} finally {
  rmSync(consumerDir, { recursive: true, force: true });
}
