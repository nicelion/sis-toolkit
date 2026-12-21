# OneRoster CLI

Use `@nicelion/oneroster-cli` to create a file you can upload to a test receiver. This walkthrough creates **cedar.zip**, a complete OneRoster 1.2 bulk export for two schools, then checks the saved file.

## How it works

`generate` reads district settings from JSON and applies command-line overrides. The generator uses a seed to create linked synthetic records. The CSV library checks the records and their references, writes the manifest, and packages the CSVs into a ZIP. The CLI creates missing directories and replaces any existing file at the output path.

`validate` checks a saved ZIP or extracted directory. Use `replay` when you have a saved sequence of dated changes. For direct access to the records in your application, use the TypeScript generator.

## 1. Set up the command

In a pnpm project, install the matching CLI release and run the remaining commands from that project.

```sh
pnpm add -D @nicelion/oneroster-cli
```

**Working from this repository?** Run `pnpm install` and `pnpm build` at the workspace root. Stay there and replace `pnpm exec oneroster` with `node packages/oneroster-cli/dist/cli.js` in each command below.

## 2. Configure your district

Save the following as `district.json` in your working directory. Both walkthroughs use this same configuration.

```json
{
  "seed": 401,
  "systemName": "Cedar Schools",
  "systemCode": "001",
  "district": { "name": "Cedar Schools", "sourcedId": "001" },
  "defaults": {
    "emails": { "student": "{role}.{sourcedId}@{domain}" },
    "counts": { "students": 1, "teachers": 1, "admins": 0, "parentsPerStudent": 0, "courses": 1, "classes": 2 }
  },
  "schools": [
    { "name": "Cedar North", "sourcedId": "002" },
    { "name": "Cedar South", "sourcedId": "003", "counts": { "students": 2 } }
  ]
}
```

The district sets one student and one teacher per school. Cedar South overrides only the student count, so it gets two students and still inherits one teacher. The zeroes exclude administrators and parents. Keep IDs such as `"001"` in quotes to preserve leading zeroes.

This example sets course counts only, so the generator picks SCED courses for each school’s grades automatically. Set `schools[i].grades` to `["06", "07", "08"]` for a middle school. To mix local and catalog titles, set `defaults.courses` to `[{ "title": "Local History" }, {}]` and change `defaults.counts.courses` to `2`. See the generator’s course plans for subject and section options.

## 3. Generate the bulk ZIP

```sh
pnpm exec oneroster generate --config district.json --out cedar.zip
```

You should see `Wrote cedar.zip`. Bulk is the default. It leaves `status` and `dateLastModified` blank. To try the built-in district instead, omit `--config district.json` and choose a different output path.

## 4. Validate and inspect the result

```sh
pnpm exec oneroster validate cedar.zip
```

Expect `OneRoster dataset is valid`. If validation fails, use the diagnostic code, filename, record number and field to locate the problem.

Open the ZIP in your archive viewer. On systems with `unzip`, you can also list the files and inspect the user rows from the terminal.

```sh
unzip -l cedar.zip
unzip -p cedar.zip users.csv
```

Start with `manifest.csv` to see which files are present and how the receiver should process them. The other seven files contain these records, excluding headers.

| File | Rows | What to check |
| --- | ---: | --- |
| `academicSessions.csv` | 2 | One school year and one term |
| `orgs.csv` | 3 | Cedar Schools and its two schools |
| `courses.csv` | 2 | One course per school |
| `classes.csv` | 4 | Two sections of each course |
| `users.csv` | 5 | Three students and two teachers |
| `roles.csv` | 5 | Each user has a primary role |
| `enrollments.csv` | 7 | Three student assignments and four teaching assignments |

Find `student-1` in `users.csv`. Its `primaryOrgSourcedId` is `002`, the ID of Cedar North in `orgs.csv`. Look up the same student ID in `roles.csv` and `enrollments.csv` to find the student role and one class assignment.

## 5. Try a different roster size

```sh
pnpm exec oneroster generate --config district.json --students-per-school 4 --out larger.zip
pnpm exec oneroster validate larger.zip
```

The flag changes the district default. Cedar North now has four students. Cedar South keeps its explicit two. Expect eight users including the teachers. Reusing the same settings, seed and package versions reproduces the records. Changing counts can shift IDs, so use a saved simulation to model changes to the original district.

## Generator flags

For an unnamed district, set the counts directly on the command line.

```bash
pnpm exec oneroster generate \
  --out ./small-oneroster.zip \
  --seed 123 \
  --mode bulk \
  --districts 1 \
  --schools-per-district 1 \
  --students-per-school 25 \
  --teachers-per-school 4 \
  --admins-per-school 1 \
  --parents-per-student 2 \
  --courses-per-school 6 \
  --classes-per-school 8
```


| Flag | Default | Description |
| --- | ---: | --- |
| `--out` | required | Output ZIP path. |
| `--config` | none | Path to a JSON generator config file. |
| `--mode` | `bulk` | OneRoster export mode: `bulk` or `delta`. |
| `--files` | all rostering files | Comma-separated data files to generate, such as `users,enrollments`. |
| `--seed` | `42` | Faker seed for deterministic generated data. |
| `--districts` | `1` | Number of districts to generate. |
| `--schools-per-district` | `2` | Number of schools in each district. |
| `--students-per-school` | `100` | Number of students in each school. |
| `--periods-per-day` | `8` | Positive number of periods in the school day. |
| `--schedule-conflict-policy` | `add-periods` | Choose `add-periods`, `add-sections`, `skip`, `allow-conflicts` or `error`. |
| `--teachers-per-school` | `10` | Starting number of teachers in each school. |
| `--max-classes-per-teacher` | Unlimited | Maximum sections per teacher across the school year. |
| `--teacher-capacity-policy` | `error` with a limit, otherwise `skip` | Choose `error`, `overload`, `add-teachers` or `skip`. |
| `--admins-per-school` | `2` | Number of administrators in each school. |
| `--parents-per-student` | `2` | Number of parent users linked to each student. |
| `--courses-per-school` | `6` | Number of courses in each school. |
| `--classes-per-school` | `12` | Initial class target for each school. |
| `--courses-per-student` | All eligible | Number of distinct courses per student. Zero leaves students unscheduled. |
| `--max-class-size` | Unlimited | Positive number of student seats per section. Teachers do not use seats. |
| `--class-size-policy` | `error` | `error`, `overfill`, `add-sections` or `skip`. |

Flags override the corresponding global config values. The CLI creates missing output directories when writing a valid ZIP.

## Configure the school day

Try a one-period day with two courses and two teachers. Save the following as `day.json`.

```json
{
  "schools": [{
    "counts": { "students": 1, "teachers": 2 },
    "courses": [{ "title": "History", "sections": 1 }, { "title": "Math", "sections": 1 }]
  }]
}
```

```sh
pnpm exec oneroster generate --config day.json --periods-per-day 1 \
  --schedule-conflict-policy add-periods --out day.zip
pnpm exec oneroster validate day.zip
```

Check `periods` in `classes.csv`. The generator adds period 2 so the student can attend both classes. Repeat with `skip` to keep a single period and omit the conflicting enrollment, or `allow-conflicts` to deliberately double-book the student. Both `error` and `add-sections` report a conflict here because the student has no free period. A new section can help when different students have different free periods.

These flags set `defaults.periodsPerDay` and `defaults.scheduleConflictPolicy`. School settings take precedence. Teachers always need a free period during overlapping terms.

## Staff the generated classes

1. Start with two teachers and eight classes. Limit each teacher to two classes and let the generator add staff.

```sh
pnpm exec oneroster generate --schools-per-district 1 --teachers-per-school 2 \
  --courses-per-school 2 --classes-per-school 8 --max-classes-per-teacher 2 \
  --teacher-capacity-policy add-teachers --out staffing.zip
pnpm exec oneroster validate staffing.zip
```

2. Open `enrollments.csv` in the ZIP and filter to `role=teacher`. Each of four teacher IDs appears twice. Match `classSourcedId` to `classes.csv` to see which sections each teacher covers.
3. Try `overload` for four classes per original teacher, `skip` for four unstaffed classes, or `error` to stop generation and report the shortage. With no limit or policy, zero teachers leaves classes unstaffed.

The flags `--teachers-per-school`, `--max-classes-per-teacher` and `--teacher-capacity-policy` set `defaults.counts.teachers`, `defaults.maxClassesPerTeacher` and `defaults.teacherCapacityPolicy`, respectively. Explicit settings on a school take precedence over the corresponding flags.

The generator balances workloads and prefers sections of the same course, then related subjects. It includes sections added for student demand. Use `--config` with `schools[].overrides.teachers` to set subject preferences or assign a particular teacher to a course or section.

## Distribute students across sections

The generator places a student in one section per selected course. The seed controls the distribution. Try the following command with the earlier `district.json` to give Cedar North 11 students, one course and three initial sections. Cedar South keeps its two students.

```sh
pnpm exec oneroster generate --config district.json --students-per-school 11 \
  --classes-per-school 3 --courses-per-student 1 --max-class-size 3 \
  --class-size-policy add-sections --max-classes-per-teacher 2 \
  --teacher-capacity-policy add-teachers --out schedule.zip
pnpm exec oneroster validate schedule.zip
```

In `enrollments.csv`, count rows with role `student` by `classSourcedId` at school `002`. Expect four sections with 3, 3, 3 and 2 students. At the same school, filter to `role=teacher`. The four sections require two teachers at two classes each. Cedar South also gets a second teacher because the generator staffs all three planned sections, including the empty one.

Try `overfill` to keep three sections with 4, 4 and 3 students. Use `skip` to leave two students without a seat or `error` to stop and report the shortage.

The equivalent JSON keys are `coursesPerStudent`, `maxClassSize` and `classSizePolicy` under `defaults` or on a school. To specify one student's complete schedule, set `overrides.students[i].enrollments` in the school configuration.

## Generator configuration

Use `--config` when you want repeatable named districts, schools, course names, grade bands, academic session dates, or ID prefixes.

Use a single district recipe or an object with a `districts` array of recipes. Each district has an exact `schools` list or a `schoolCount` for unnamed schools. Count flags override district defaults. Explicit school settings win. Use `--districts` to repeat a recipe without fixed IDs, or supply explicit recipes for distinct districts.

Migrate older configurations by moving counts into `defaults.counts` and removing the `PerSchool` suffix. Replace district and school name arrays with the objects above. Move output settings to `--mode` and `--files`. Unknown settings fail before writing.

## Bulk and delta modes

Bulk mode is the default.

```bash
pnpm exec oneroster generate --mode bulk --out ./bulk.zip
```

Bulk generated rows leave `status` and `dateLastModified` blank.

For a synthetic delta, the generator marks every selected row `active` with the fixed timestamp `2026-01-01T00:00:00.000Z`. It does not compare the output with an earlier ZIP.

```bash
pnpm exec oneroster generate --mode delta --out ./delta.zip
```

### Export the same changes in both modes

Use `replay` for the final bulk ZIP. For a delta containing only the changes since the baseline, use the generator with the same simulation. The [generator walkthrough](../oneroster-generator/README.md#replay-a-transfer-and-arrival) explains each step and shows how to inspect the CSVs.

1. In a Node.js 22.17+ project with the CLI installed, install the matching generator and CSV library. Copy the transfer and arrival example into your project. Run these steps in a directory where the example files and ZIPs can be replaced.

   ```sh
   pnpm add -D @nicelion/oneroster-generator @nicelion/oneroster
   cp node_modules/@nicelion/oneroster-generator/examples/transfer.json simulation.json
   cp node_modules/@nicelion/oneroster-generator/examples/export-simulation.mts .
   ```

2. Replay both days and validate the complete roster.

   ```sh
   pnpm exec oneroster replay simulation.json --out final.zip
   pnpm exec oneroster validate final.zip
   ```

3. Run the generator script on the same input. It writes the starting roster, final roster and changes between them.

   ```sh
   node --experimental-strip-types export-simulation.mts
   ```

4. Compare `users.csv` in each ZIP. Both `final.zip` and `bulk.zip` contain all six users. Load `baseline.zip` before applying `delta.zip` to a separate receiver. The delta contains just two user rows, the transferred student and the new arrival.

## Partial delta files

SIS delta exports often contain only the records that changed. For example, a package might include new users and enrollments while referencing existing schools and classes that are not included in the ZIP.

Use `--files` to select the data CSVs. The manifest is always included.

```bash
pnpm exec oneroster generate \
  --mode delta \
  --files users,enrollments \
  --out ./new-users-and-enrollments.zip
```

Each selector accepts the filename with or without the `.csv` extension.

- `academicSessions` or `academicSessions.csv`
- `orgs` or `orgs.csv`
- `courses` or `courses.csv`
- `classes` or `classes.csv`
- `users` or `users.csv`
- `roles` or `roles.csv`
- `enrollments` or `enrollments.csv`

The CLI validates a standalone file set without a Receiver snapshot. Delta rows can reference records held by the receiver. The CLI warns about unresolved references because it cannot verify those records. Bulk references must resolve within the supplied file set, even with `--files`.

## Validate a ZIP or directory

Check the saved ZIP.

```bash
pnpm exec oneroster validate ./cedar.zip
```

If you extracted the CSVs, pass the directory that contains `manifest.csv`.

```bash
pnpm exec oneroster validate ./oneroster-csv-directory
```

Both commands use the same OneRoster 1.2 CSV contract as `createOneRoster({ version: "1.2" })`. Diagnostics go to standard error with the severity, code, filename, and available record and field details. For example, a partial Delta export can produce this warning.

```text
warning [unresolved_reference] users.csv:record 2:primaryOrgSourcedId: External reference to orgs.csv.
```

Warnings allow the command to succeed with exit code `0`. Errors return `1`. Generation validates the file set before writing the ZIP.

The validator checks the following parts of the exchange.

- CSV headers and required fields
- OneRoster enum values
- sourcedId formatting
- bulk and delta status rules
- manifest consistency
- cross-file references between orgs, users, courses, classes, roles, enrollments, and academic sessions

## Reproduce a reviewed generation plan

Save the successful result of `createGenerationRecipe(plan, profile)` from
`@nicelion/oneroster-generator` by writing `JSON.stringify(result.data)` to
`recipe.json`. Use a plan returned by `previewGeneration` or `rerollPlan`.

```sh
pnpm exec oneroster generate --recipe recipe.json --out bulk.zip
```

This command checks package and template versions, recomputes the plan,
checks its revision and writes a bulk ZIP using the saved exchange profile.
It reports the plan revision and diagnostics as JSON. To change settings,
review a new plan first. Keep the original snapshot and ZIP for historical
comparisons and byte-identical retries.

## Replay a roster simulation

Download a simulation from **Roster changes** in the web harness or serialize a generator `Simulation`. Run the following command in CI.

```sh
pnpm exec oneroster replay simulation.json --out final.zip
```

The command prints one JSON object to stdout. Check `valid` and `diagnostics` for execution failures, then `passed` and `mismatches` for unmet assertions. Both kinds of failure exit with status 1. A valid run lists per-step summaries and resolved operations, plus the final revision ID. Omit `--out` for checks alone. The CLI writes the final bulk ZIP only after a passing run. Keep the harness archive for exact retries and check observed receiver results there.
