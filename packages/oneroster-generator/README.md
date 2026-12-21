# @nicelion/oneroster-generator

Use `@nicelion/oneroster-generator` to create synthetic OneRoster 1.2 records for integration tests. This walkthrough builds **cedar.zip** for two schools, then reads it back to check the users and enrollments.
See the [reference schools and measured capacity](BENCHMARKS.md) for a reproducible plan, CLI replay and scale fixtures.

## How it works

1. `resolveConfig` checks a district configuration and shows the settings each school inherits. This optional preview creates no records.
2. `generateFileSet` creates and validates linked records in memory. With the same settings, seed and package versions, you get the same records.
3. `createOneRoster` from `@nicelion/oneroster` gives you the CSV writer and parser. The writer produces ZIP bytes. Your application decides where to save them.

Check `valid` before reading `data` at each step. Inspect `diagnostics` for errors and warnings. If a test only needs records, stop after generation and use `roster.data.files`. For a district that changes over time, start with `createDistrict` and save its snapshot.

To see how a roster changes over time, [export the same simulation in bulk and delta modes](#replay-a-transfer-and-arrival).

### Keep assignments stable while editing

Call `identifySettings(config)` once **before** editing a legacy district. Save the successful result’s `data`. New baselines also save these identities in `snapshot.config`. Each school and each listed course has a numeric `settingsId`, unique in its list. Keep it when renaming or moving an item. Assign a fresh ID when replacing an item. The generator processes each list in settings ID order, independently of exported `sourcedId` values.

Migration binds student and teacher course indexes and explicit family school indexes to their original targets. The resulting `courseSettingsId` and `schoolSettingsId` take precedence over indexes. Update those references when changing a target. Missing targets produce diagnostics.

For school-specific student, staff and fixed parent name streams, set `nameScope: "school"`. The default district stream preserves existing seeded names. Realistic families and shared surnames remain district-wide. Changing population counts can change family groupings and generated sequential IDs.

### Start from a school template

Use `listSchoolTemplates()` to choose a grade span. A custom template requires explicit grades.

```ts
const result = resolveSchoolTemplate({
  template: "k8", settingsId: 7,
  district: { classrooms: 4, classSize: 24, sectionSize: 25 },
  school: { specials: ["Art", "PE"] },
  byGrade: { "06": { students: 101 } },
  offerings: [{ grade: "06", subject: "Math", sections: 6 }]
});
if (result.valid) {
  console.log(result.data.resolved);
  const baseline = generateBaseline({ schools: [result.data.school] });
}
```

Classroom grades multiply classrooms by class size. Departmental grades use one population cohort per grade
and regroup students for each subject. Section recommendations round demand divided by section size up.
Here Math has six sections despite a recommendation of five. Remove the override to restore five.
Use `variation: { seed: 42, percent: 10 }` to vary preset classroom sizes and departmental populations
by school settings ID and grade. Explicit values stay fixed. Reuse the template input without the
school settings ID or individual `overrides`. Supply these separately for each school.

### Offer a district course at several schools

Give each entry in `courseCatalog` a unique numeric `settingsId` and a title. Reference that ID with `catalogId` in a school's `courses` or in `defaults.courses`. Each offering has its own settings ID, section count and calendar terms. Omit `catalogId` to define a local course.

```json
{
  "courseCatalog": [
    { "settingsId": 8, "title": "Algebra I", "grades": ["09", "10"], "instructionalCategory": "departmental-core" }
  ],
  "schools": [
    { "name": "North", "grades": ["09"], "courses": [
      { "catalogId": 8, "sections": 2, "terms": ["Fall Term"] },
      { "title": "River Studies", "subjects": ["Ecology"], "sections": 1 }
    ] },
    { "name": "South", "grades": ["10"], "courses": [
      { "catalogId": 8, "sections": 3, "instructionalCategory": "intervention" }
    ] }
  ]
}
```

Inspect `resolveConfig` to see grade eligibility restricted to the school's grades. The offering can override `grades`, `title`, `subjects`, `scedCode` and `instructionalCategory`. Catalog offerings and local courses with grades or a category use case-insensitive SCED title matches to fill missing codes and subjects. Algebra I supplies `02052` and Mathematics. The category stays in the plan.

### Model student programs

Set `studentPrograms` on a school. Each program has its own seeded participation probability per student, independent of personal traits. Use zero-based `studentIndexes` to guarantee participation. Omit the rate for explicit placements only. For example, if course 10 is grade-level Math and 11 is advanced Math, this pathway accelerates some ninth graders and specifies a separate step for tenth graders. The second program models interest in course 20.

```ts
studentPrograms: [
  { settingsId: 1, participationRate: 0.15, studentIndexes: [0], rules: [
    { grade: "09", require: [11], exclude: [10] },
    { grade: "10", require: [12], exclude: [11] }
  ] },
  { settingsId: 2, participationRate: 0.4, rules: [{ grade: "09", prefer: [20] }] }
]
```

Use course settings IDs throughout. A required course grants eligibility and counts toward matching choice groups. Exclude a usual requirement to replace it, for example with reading intervention. Preferences guide eligible choices within capacity. Fixed student schedules must satisfy the resulting requirements. The planner applies only the current grade’s step and reports capacity conflicts instead of skipping placements when programs are enabled.

## 1. Set up a Node project

This example uses Node.js 22.17 or newer with TypeScript type stripping. Install matching package versions in a pnpm project.

```sh
pnpm add -D @nicelion/oneroster-generator @nicelion/oneroster
```

**Working from this repository?** Run `pnpm install` and `pnpm build` at the workspace root, then `cd packages/oneroster-generator`. You can skip typing out the files in steps 2 and 3 by running these commands in that package directory.

```sh
cp examples/two-schools.json district.json
cp examples/generate.mts generate.mts
```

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

## 3. Generate, write and read back the ZIP

Save the following as `generate.mts` beside `district.json`. Run it from that directory. It writes `cedar.zip` in the current directory and replaces any existing file with that name.

```ts
import { readFileSync, writeFileSync } from "node:fs";
import { generateFileSet, resolveConfig } from "@nicelion/oneroster-generator";
import { createOneRoster } from "@nicelion/oneroster";

const config = JSON.parse(readFileSync("district.json", "utf8"));
const plan = resolveConfig(config);
if (!plan.valid) throw new Error(JSON.stringify(plan.diagnostics));
for (const school of plan.data.schools) {
  console.log(school.name, school.counts.students);
}

const roster = generateFileSet(config);
if (!roster.valid) throw new Error(JSON.stringify(roster.diagnostics));

const csv = createOneRoster({ version: "1.2" });
const zip = csv.write(roster.data, "zip");
if (!zip.valid) throw new Error(JSON.stringify(zip.diagnostics));
writeFileSync("cedar.zip", zip.data);

const saved = csv.parse(readFileSync("cedar.zip"));
if (!saved.valid) throw new Error(JSON.stringify(saved.diagnostics));
console.log("Users:", saved.data.files["users.csv"]?.rows.length);
console.log("Enrollments:", saved.data.files["enrollments.csv"]?.rows.length);
```

## 4. Run the script and check the counts

```sh
node --experimental-strip-types generate.mts
```

The first two lines come from the plan. The totals come from parsing the saved ZIP.

```text
Cedar North 1
Cedar South 2
Users: 5
Enrollments: 7
```

Each school has two sections of one course. Three students each take one section and two teachers each teach both sections, giving seven enrollments. To follow a reference, find `student-1` in `users.csv` and match its `primaryOrgSourcedId` to Cedar North’s `002` in `orgs.csv`.

## 5. Customize the next run

Change `defaults.counts.students` to `4` and run the script again. Cedar South still has two students because of its override. Expect eight users and ten enrollments. Changing counts can shift ordinal IDs. To add students while retaining existing identities, save a district snapshot and apply an arrival instead.

## Migrate the generator and harness

Upgrade the generator, CLI and web harness together. The CSV binding keeps its existing API. TypeScript callers should replace `generateOneRosterFileSet` with `generateFileSet(config, options)`. Read `diagnostics` on both outcomes and access `data` only after checking `valid`. The CLI rejects retired JSON keys.

| Previous input | New input |
| --- | --- |
| `OneRosterGeneratorConfig` | `DistrictConfig` for one district or `FileSetConfig` for an exchange |
| `districtNames`, `districtDefaults` | One `district` object with `name` and optional `sourcedId` per recipe. Group recipes in `districts` for one exchange. |
| `schoolNames`, `schoolDefaults` | Exact `schools` list under its district. Include an empty object for each unnamed school, or use only `schoolCount`. |
| `counts.studentsPerSchool` and similar targets | `defaults.counts.students`, `teachers`, `admins`, `courses`, `classes` and `parentsPerStudent`. Use `schools[i].counts` for overrides. |
| `gradeBands`, parallel course arrays | `grades` and `courses` under defaults or a school. Each course groups `title`, `subjects`, `sections` and `terms`. |
| `schoolYear` and flat term fields | `calendar` with an array of named `terms` |
| `mode`, `files` | Second argument in TypeScript or CLI flags `--mode` and `--files` |

Keep the original database path in `ONEROSTER_WEB_DB`. On first open the harness backs up a version 2 database to a sibling file ending in `.v2-backup` and migrates its saved records transactionally. Preserve the backup. To inspect an original database with the previous release, point that release at a copy of the backup. Historical settings may be unknown. The saved rows, reservations reconstructed from available revisions, ZIPs and receiver observations remain the evidence for earlier runs. Never rebuild old identities from a recipe.

## Replay a transfer and arrival

### 1. Prepare the simulation

Use the Node project from step 1 above. The packaged simulation starts with three students and two teachers. On October 1, `student-1` transfers from school `002` to `003`. On October 2, `student-4` joins school `003`. Both exports below include the effects of both days.

Copy the simulation and script into your working directory. Use a fresh directory for the example files if you want to keep existing files with these names.

```sh
cp node_modules/@nicelion/oneroster-generator/examples/transfer.json simulation.json
cp node_modules/@nicelion/oneroster-generator/examples/export-simulation.mts .
```

Inside this repository, run these commands instead from `packages/oneroster-generator` after the workspace build.

```sh
cp examples/transfer.json simulation.json
cp examples/export-simulation.mts .
```

### 2. Replay once and write both exports

Open `export-simulation.mts` to follow the steps below. The script runs the simulation once and checks its expected changes. It keeps the starting and final snapshots so both exports describe the same district at the end of October 2.

- **Bulk** uses `final.roster` directly. It includes every record in the final snapshot, including unchanged schools and classes.
- **Delta** uses `generateDelta(start, final)` to find the net changes since the baseline. The writer uses `receiverSnapshot` to check references to unchanged records that the receiver already has.

```ts
import { readFileSync, writeFileSync } from "node:fs";
import { generateDelta, runSimulation } from "@nicelion/oneroster-generator";
import { createOneRoster } from "@nicelion/oneroster";

const simulation = JSON.parse(readFileSync("simulation.json", "utf8"));
const run = runSimulation(simulation);
if (!run.valid) throw new Error(JSON.stringify(run.diagnostics));
if (run.data.mismatches.length) throw new Error(JSON.stringify(run.data.mismatches));
const { start, final } = run.data;

const csv = createOneRoster({ version: "1.2" });
const baseline = csv.write(start.roster, "zip");
if (!baseline.valid) throw new Error(JSON.stringify(baseline.diagnostics));
const bulk = csv.write(final.roster, "zip");
if (!bulk.valid) throw new Error(JSON.stringify(bulk.diagnostics));

const changes = generateDelta(start, final);
if (!changes.valid) throw new Error(JSON.stringify(changes.diagnostics));
const receiver = createOneRoster({ version: "1.2", receiverSnapshot: start.roster });
const delta = receiver.write(changes.data, "zip");
if (!delta.valid) throw new Error(JSON.stringify(delta.diagnostics));

writeFileSync("baseline.zip", baseline.data);
writeFileSync("bulk.zip", bulk.data);
writeFileSync("delta.zip", delta.data);
```

Run the script from the directory containing `simulation.json`. It replaces any existing `baseline.zip`, `bulk.zip` and `delta.zip` there.

```sh
node --experimental-strip-types export-simulation.mts
```

### 3. Compare the CSVs

Open each ZIP in a separate folder and count data rows, excluding headers. The delta contains only the three files below and `manifest.csv`.

| File | Baseline | Final bulk | Delta | What changed |
| --- | ---: | ---: | ---: | --- |
| `users.csv` | 5 | 6 | 2 | One student moved and one joined. |
| `roles.csv` | 5 | 7 | 3 | One school role ended and two began. |
| `enrollments.csv` | 7 | 9 | 3 | One enrollment ended and two began. |

Find `student-1` in `users.csv`. Its `primaryOrgSourcedId` changes from `002` in the baseline to `003` in both exports. The bulk rows have blank `status` and `dateLastModified` fields. The delta timestamps the transfer on October 1 and the arrival on October 2.

In the delta’s `enrollments.csv`, find the row for `student-1` with `endDate` set to `2025-10-01`. It has `status=active` because ending an enrollment updates the record. An explicit removal would use `tobedeleted`.

### 4. Test each import path

For a bulk import, load `bulk.zip` into an empty test receiver. For a delta import, start a separate test receiver with `baseline.zip`, then apply `delta.zip`. If you reuse one receiver, reset it between runs. Both paths should leave six users, with `student-1` and `student-4` at school `003`.

For another run, download **Simulation JSON** from **Roster changes** in the web harness and use it as `simulation.json`. The counts above apply to the packaged example. To inspect each step, log `run.data.steps` after the simulation checks. To check the final bulk result from the CLI, run `pnpm exec oneroster replay simulation.json --out final.zip` with the CLI installed.

## Usernames and email addresses

Set `defaults.emails` and `defaults.usernames` by primary role (`student`, `parent`, `teacher`, or `admin` for `siteAdministrator`). Each school inherits those maps by role and can set its own `domain` (default `example.edu`). The CLI accepts the same JSON through `generate --config`. See [the two-school example](examples/two-schools.json).

```ts
import { generateFileSet, previewEmail } from "@nicelion/oneroster-generator";

const template = "{firstName}.{lastName}@{domain}";
const preview = previewEmail({
  template, firstName: "Éva", lastName: "de León", domain: "East.test",
  existing: ["eva.de-leon@east.test"]
});
if (preview.valid) console.log(preview.data); // eva.de-leon2@east.test

const result = generateFileSet({
  defaults: { emails: { student: template }, usernames: { student: "{role}.{sourcedId}" } },
  schools: [{ domain: "east.test" }, { domain: "west.test" }]
});
```

Both `previewEmail` and `previewUsername` accept `firstName`, `lastName`, `districtAbbreviation`, `schoolAbbreviation`, `role`, `sourcedId`, and `domain`. Tokens are lowercased, stripped of combining accents and normalized with hyphens for spaces. Literal template text keeps its case. Unknown tokens produce `unknown_template_variable` and known tokens without values produce `missing_template_variable`. The default username is `{firstName}.{lastName}.{sourcedId}` and the default email adds `@{domain}`.

Set `collisionPolicy` in defaults, a school, or a preview. The default `suffix` checks case-insensitive duplicates in generation order across the file set, separately for usernames and emails. Suffixes start at 2 and precede the email domain. Use `reject` to fail or `allow` to keep duplicates. A preview can supply an exact `override` and a list of `existing` values. A conflicting override fails unless duplicates are allowed.

## Deterministic sourced IDs

Pass [the identity example](examples/identity.json) to `generateFileSet` or run
`pnpm exec oneroster generate --config examples/identity.json --out ids.zip`. The web profile exposes the same formats under sourcedId formats.

Set `idFormats` for district, school, schoolYear, term, student, parent, teacher, admin, role, course, class or enrollment. A school's `idFormats` overrides individual keys for its own records. An omitted key keeps the prefixed default (for example `student-1`). Use either `idPrefixes` or `idFormats` for a given district key.

- `{"kind":"sequence","start":7,"prefix":"T","padding":4}` produces `T0007`. The prefix defaults to empty. Start defaults to 1. Padding is a minimum width up to 128. Set an inclusive `end` to bound a range. Exhaustion returns `id_exhausted`.
- `{"kind":"template","template":"{districtAbbreviation}-{schoolAbbreviation}-{year}-{sequence}"}` produces `LD-N-2026-1` in the example. Templates take the same numeric options, require `{sequence}` and preserve literal text. Supply abbreviations for tokens you use. Unknown tokens fail configuration and unavailable values return `missing_id_variable`.
- `{"kind":"uuid"}` derives a UUIDv8 from the first 16 bytes of SHA-256 over UTF-8 compact JSON `["oneroster-id-v1",42,"student",1]` (version tag, seed, kind, one-based candidate). Set the version nibble to 8 and the variant bits to 10 binary. The first student for seed 42 is `391aee9f-3100-8374-90d9-6102e4c41f36`. Seed 7 gives `8459ddf3-d60c-831b-b2f2-a0ac7810b243`.

Fixed district and school `sourcedId` strings reserve their values first. Duplicates fail with `conflicting_input`. Generated candidates skip reserved values within their CSV file across all districts before file selection. All user roles share one space. Within each district the generator allocates students and staff before fixed parents, even though parent rows appear first. Changing the fixed parent count leaves student and staff names, IDs and schedules stable. Explicit usernames and emails take priority over generated values. Repeating a request starts with independent reservations.

## Assign teachers to sections

The generator staffs each school after student enrollment determines the final section count. It balances the number of classes across teachers, keeping sections of the same course together where workloads allow. When a teacher needs another course, the planner prefers a matching subject from SCED or your own course data. The district seed breaks ties. Each staffed class has at most one primary teacher at a time, and teachers use no student seats.

### 1. Set the starting staff and workload limit

Set `counts.teachers` to the starting staff size. Set `maxClassesPerTeacher` to a positive number of sections across the school year. Omit the maximum for unlimited classes. Both settings and the capacity policy can be set in district `defaults` or on an individual school.

Set `staffing: "derived"` in district defaults or on a school to calculate `counts.teachers` from the final sections. A school can override this default with its own teacher count or `staffing: "explicit"`. Choose only one of derived staffing and a teacher count at the same level.

- Courses with `keepCohorts: true` and an omitted or `classroom-core` instructional category share a teacher per classroom across subjects.
- Other courses share teachers within the same instructional category and first subject. For example, four classrooms taking four core courses and two `related-arts` courses with subjects Art and PE need four classroom teachers and two specialists. Use distinct subjects if SCED groups several courses together.
- Each school reserves explicit teaching assignments first. A teacher can cover several groups by explicit assignment. Additional teachers cover sections beyond `maxClassesPerTeacher`. Fixed assignments above that limit cause a diagnostic unless you select `overload`.

For rotating classes, set `teacherWorkload` on the school or in district defaults. For example, a specialist teaching four Art sections each weekday can use the following limits with five instructional bells per day.

```json
{
  "maxClassesPerTeacher": 20,
  "teacherWorkload": {
    "maxPeriodsPerDay": 4,
    "maxPeriodsPerCycle": 20,
    "minPlanningPeriodsPerDay": 1,
    "maxPreparations": 1
  }
}
```

Use five Art offerings with four sections each and set each offering’s `meeting.weekdays` to one of `[1]` through `[5]`. Preparations count distinct catalog IDs or local course titles. A cycle follows the school’s rotation or a Monday-based week when no rotation is defined. The planner checks the assigned teachers on actual meeting dates. If a limit fails, change the responsibilities, staffing or meeting patterns. Set `overrides.teachers[].unavailable` to an array of meeting patterns such as `[{"weekdays":[1],"period":1}]` to exclude those bells from teaching and planning. Breaks never count as planning periods.

Shared teachers work at one school each day by default. Set `sameDayTravelMinutes` on a `sharedTeachers` entry to allow same-day sharing with that minimum gap. Each participating school’s limits apply to the combined workload. The planner reports `unchecked_travel` or `unchecked_workload` warnings when it lacks timing detail. Include those codes in `strictWarnings` to require verification.

### 2. Choose a capacity policy for explicit staffing

Set `teacherCapacityPolicy` alongside `maxClassesPerTeacher`. Each setting inherits independently. For example, a school can raise its limit and keep the district’s policy.

| Policy | Result |
| --- | --- |
| `error` | Stop with a `teacher_capacity` diagnostic. This is the default when a maximum is set. |
| `overload` | Distribute extra classes across existing teachers. Requires at least one teacher when there are classes. |
| `add-teachers` | Generate enough additional teachers to cover every section within the maximum. |
| `skip` | Keep classes and student enrollments, leaving excess sections without a teacher. This preserves zero-teacher schools when no limit or policy is set. |

### Qualifications and dated responsibilities

Use `overrides.teachers[].qualifications` to restrict a teacher to a list of subjects. A match on any course subject qualifies the teacher. Omit the list for a generalist or pass an empty list for no qualifications. The school or district `qualificationPolicy` defaults to `preferred`, which favors qualified staff and reports `unqualified_teacher` warnings for exceptions. Choose `strict` to reject exceptions, including fixed assignments, or `unrestricted` to ignore qualifications. The separate `subjects` preference never changes a teacher’s qualifications.

For a handoff, end one lead assignment on the date the next begins. Assignment dates must fall within the class terms. For example, put these entries in `overrides.teachers` at a school with four teachers.

```json
[
  { "index": 0, "assignments": [{ "courseIndex": 0, "endDate": "2025-10-01" }] },
  { "index": 1, "assignments": [{ "courseIndex": 0, "beginDate": "2025-10-01" }] },
  { "index": 2, "assignments": [{ "courseIndex": 0, "responsibility": "co-teacher" }] },
  { "index": 3, "assignments": [{ "courseIndex": 0, "responsibility": "support" }] }
]
```

The default responsibility is `lead`. Resolved `teachingAssignments` retain the distinction between co-teaching and support. Both export as non-primary teacher enrollments. The timetable reserves each instructor for the section’s periods only during their assignment dates, including the start and excluding the end.

### 3. Assign a course or a specific section

Save this example as `district.json` in a separate working directory with the `generate.mts` script from the walkthrough. A teacher’s `subjects` are preferences. Use `assignments` to reserve specific classes.

```json
{
  "defaults": { "maxClassesPerTeacher": 2, "teacherCapacityPolicy": "add-teachers" },
  "schools": [{
    "counts": { "teachers": 2 },
    "courses": [
      { "title": "Algebra", "subjects": ["Mathematics"], "sections": 3 },
      { "title": "Geometry", "subjects": ["Mathematics"], "sections": 3 }
    ],
    "overrides": {
      "teachers": [
        { "index": 0, "sourcedId": "T01", "assignments": [{ "courseIndex": 0 }] },
        { "index": 1, "sourcedId": "T02", "subjects": ["Mathematics"],
          "assignments": [{ "courseIndex": 0, "sectionIndex": 2 }] }
      ]
    }
  }]
}
```

### 4. Verify the teaching assignments

Run `node --experimental-strip-types generate.mts` and open `cedar.zip`. The resolved plan has three teachers in `schools[0].counts.teachers`. In `enrollments.csv`, filter to `role=teacher` and match `classSourcedId` to `classes.csv`. T01 teaches the first two Algebra sections. T02 teaches the third and one Geometry section. The added teacher covers the remaining two Geometry sections.

Indexes start at zero. A section assignment takes precedence over a whole-course assignment. Duplicate claims for the same target fail validation. If fixed assignments exceed one teacher’s limit, `overload` honors them and `skip` leaves the excess unstaffed. Both `error` and `add-teachers` report the conflict because a new teacher cannot satisfy a fixed assignment.

## Prevent student schedule conflicts

Set district `scheduling` independently of how schools derive their populations. For example, use `{"scheduling":{"level":"periods","strategy":"balanced","maxAttempts":32}}`.

- `roster-only` keeps enrollment and staffing checks, omits periods and reports `unchecked_schedule`. Workload and travel checks that need a timetable can also produce warnings.
- `periods` checks section periods and overlapping terms. Supply bells for day-specific meetings, rotations and teacher availability.
- `master` requires a bell schedule at each school. Give shared teachers timed periods to verify travel between schools.

With explicit scheduling, a fixed day is the default. Omit `scheduling` to keep the original scheduling and expansion defaults. Inspect `sectionPeriods` on each scheduled offering. The planner tries the lowest-conflict periods first and revisits earlier choices after a conflict, retaining fixed seats and responsibilities. Each attempt checks the district including visitors and shared teachers. Search varies periods and rematches eligible seats within courses, retaining course selections and teaching teams. Strategies allow four (`fast`), 32 (`balanced`, default) or 256 (`thorough`) district attempts. A positive `maxAttempts` overrides this budget. A fixed collision produces `schedule_conflict`. A budget cutoff with unexplored alternatives produces `search_exhausted`.

The generator plans a school’s classes for the full year. Two classes can share a period if their terms do not overlap or they have no students or teachers in common. The generator checks term dates even when the terms have different names. The same seed and settings reproduce the schedule.

For a dated timetable, give `calendar.terms` entries unique titles, inclusive starts and exclusive ends. A term can name a containing term in `parent` and set `type` to `semester`, `gradingPeriod` or `term`. Use a term spanning the year for annual offerings.

Set `defaults.bellSchedule` for district instructional days, or replace it on a school. The following school runs Art every sixth instructional day.

```json
{
  "bellSchedule": {
    "cycle": ["A", "B", "C", "D", "E", "F"],
    "closedDates": ["2025-09-01"],
    "bells": [
      { "period": "Studio", "start": "08:00", "end": "09:00" },
      { "break": "Recess", "start": "09:00", "end": "09:15" },
      { "period": 2, "start": "09:15", "end": "10:00" }
    ],
    "overrides": [{ "cycleDay": "F", "bells": [{ "period": "Studio", "start": "10:00", "end": "11:00" }] }]
  },
  "courses": [{ "title": "Art", "sections": 1, "meeting": { "cycleDays": ["F"], "period": "Studio" } }]
}
```

Weekdays use Monday 1 through Sunday 7 and default to Monday through Friday. The cycle starts on the first instructional day and skips closures. A day can match one override by weekday, cycle day or both. Courses meet daily within their selected terms unless filtered by `meeting.weekdays` or `meeting.cycleDays`. Both filters must match when supplied. Each section uses one period available on all its dates. Configured bells prevent automatic extra periods. Inspect `instructionalDays` on the resolved school and `meetingDates` and `sectionPeriods` on each offering. The ZIP includes period labels and academic sessions. Clock times and rotations stay in the plan.

Set `periodsPerDay` to a positive integer (default 8) and `scheduleConflictPolicy` under district `defaults` or on a school. Each school setting overrides the corresponding district setting. The planner tries alternate sections of the same course and can move other students to make room. It respects fixed section choices and class capacity.

| Policy | When a conflict remains |
| --- | --- |
| `add-periods` (default) | Extend the day to keep students and teachers conflict-free. |
| `add-sections` | Try a new section in a free period and apply the teacher capacity policy again. Report a conflict if the student has no free period or the section cannot resolve it. |
| `skip` | Omit conflicting automatic student enrollments. Keep the classes and report incompatible explicit schedules. |
| `allow-conflicts` | Permit overlapping student classes for test data. Teachers must still be available. |
| `error` | Return a `schedule_conflict` diagnostic before writing any files. |

Only `add-periods` can extend the day. With a fixed day, an unavailable teacher can cause a scheduling error even with `skip`. The planner schedules courses in sequence and does not exhaustively search every timetable. It never changes the periods in an existing snapshot.

### Try a one-period day

1. Save this as `district.json` alongside the generation script in a separate working directory.

```json
{
  "defaults": { "periodsPerDay": 1, "scheduleConflictPolicy": "add-periods" },
  "schools": [{
    "counts": { "students": 1, "teachers": 2, "admins": 0, "parentsPerStudent": 0 },
    "courses": [
      { "title": "History", "sections": 1 },
      { "title": "Math", "sections": 1 }
    ]
  }]
}
```

2. Run `node --experimental-strip-types generate.mts`. In `cedar.zip`, find the two student rows in `enrollments.csv`. Match their `classSourcedId` values to `sourcedId` in `classes.csv`. History is in period 1 and Math is in period 2.
3. Switch to `skip` and run again. Both classes now meet in period 1 with different teachers. Only one student enrollment remains.
4. Try `error` or `add-sections`. Both report a conflict because the student needs two different periods. A second section in the same period cannot help. For a dated timetable, give `calendar.terms` entries unique titles, inclusive starts and exclusive ends. A term can name a containing term in `parent` and set `type` to `semester`, `gradingPeriod` or `term`. Use a term spanning the year for annual offerings.

Set `defaults.bellSchedule` for district instructional days, or replace it on a school. The following school runs Art every sixth instructional day.

```json
{
  "bellSchedule": {
    "cycle": ["A", "B", "C", "D", "E", "F"],
    "closedDates": ["2025-09-01"],
    "bells": [
      { "period": "Studio", "start": "08:00", "end": "09:00" },
      { "break": "Recess", "start": "09:00", "end": "09:15" },
      { "period": 2, "start": "09:15", "end": "10:00" }
    ],
    "overrides": [{ "cycleDay": "F", "bells": [{ "period": "Studio", "start": "10:00", "end": "11:00" }] }]
  },
  "courses": [{ "title": "Art", "sections": 1, "meeting": { "cycleDays": ["F"], "period": "Studio" } }]
}
```

Weekdays use Monday 1 through Sunday 7 and default to Monday through Friday. The cycle starts on the first instructional day and skips closures. A day can match one override by weekday, cycle day or both. Courses meet daily within their selected terms unless filtered by `meeting.weekdays` or `meeting.cycleDays`. Both filters must match when supplied. Each section uses one period available on all its dates. Configured bells prevent automatic extra periods. Inspect `instructionalDays` on the resolved school and `meetingDates` and `sectionPeriods` on each offering. The ZIP includes period labels and academic sessions. Clock times and rotations stay in the plan.

Set `periodsPerDay` to 2 to fit both classes.

## Keep classrooms together across subjects

Use a cohort population source to count each student once. This example creates
100 third graders, 16 sections and 400 student enrollments without a homeroom.

```ts
const school = {
  grades: ["03"],
  populationSources: [{ grade: "03", cohorts: { count: 4, size: 25 } }],
  courses: ["Math", "Science", "Reading", "History"].map(title => ({
    title, sections: 4, keepCohorts: true
  }))
};
```

Add `sizeOverrides: { 1: 21 }` inside `cohorts` to give the second classroom
21 students and reduce the grade total to 96. Inspect `population.cohorts` on
the resolved school for school-local IDs and zero-based student positions.
Each course with `keepCohorts` needs one section per eligible classroom and
must include every member. Other courses can group students independently.

To combine or split classrooms, use `cohortSeats` instead of `keepCohorts`.
Each entry assigns exact seats to one section by cohort ID. For example,
give each of grades 03 and 04 two classrooms of six students. Then use these
offerings to combine grades for Science and split grade 03 for PE.

```ts
const courses = [
  { title: "Science", grades: ["03", "04"], sections: 2,
    cohortSeats: [{ "03:0": 6, "04:0": 6 }, { "03:1": 6, "04:1": 6 }] },
  { title: "PE", grades: ["03"], sections: 3,
    cohortSeats: [{ "03:0": 4 }, { "03:0": 2, "03:1": 2 }, { "03:1": 4 }] }
];
```

Include every eligible classroom member exactly once. Pinned students take
their seats first, then remaining students fill sections in classroom order.
Omit both settings for independent seeded grouping by course.

## Set enrollment requirements by grade

Use each offering's `settingsId` to identify the courses in a rule. These
school settings give every ninth grader one math course and English I.
The other 20 English seats go to eligible tenth graders.

```ts
const school = {
  grades: ["09", "10"],
  populationSources: [
    { grade: "09", courseSettingsIds: [1, 2] },
    { grade: "10", courseSettingsIds: [4] }
  ],
  courses: [
    { settingsId: 1, title: "Algebra", grades: ["09"], sections: 6, classSize: { exact: 25 } },
    { settingsId: 2, title: "Geometry", grades: ["09"], sections: 2, classSize: { exact: 25 } },
    { settingsId: 3, title: "English I", grades: ["09", "10"], sections: 10,
      classSize: { exact: 22 }, gradeAllocations: { "09": 200, "10": 20 } },
    { settingsId: 4, title: "History", grades: ["10"], sections: 2, classSize: { exact: 25 } }
  ],
  enrollmentRequirements: [
    { grade: "09", kind: "choose-one", courseSettingsIds: [1, 2] },
    { grade: "09", kind: "required", courseSettingsIds: [3] },
    { grade: "10", kind: "optional", courseSettingsIds: [3] }
  ]
} satisfies SchoolConfig;
```

Use `kind: "choose-several"` with `count: 2` to require two distinct
courses from a group. A course can appear in one rule per grade.
Optional courses fill requested seats or a student's remaining course load.
An explicit student schedule must satisfy that grade's requirements.

By default the grade's load follows its requirements and requested seats.
Set school `courseLoads: { "09": { min: 6, target: 7, max: 8 } }` to aim
for seven academic courses while allowing six or eight to accommodate
seat limits. This overrides `coursesPerStudent` for ninth graders.
The bounds apply to explicit schedules too. Alternatives in one choice
group must count equally when a load is specified.

Each offering has four independent switches, all enabled by default.
For a scheduled advisory outside the academic load, add it to the required
courses and set `countsTowardLoad: false`. Set `scheduled: false` to reserve
no time, or `requiresTeacher: false` to assign no teacher.
With `includeInExport: false`, the baseline retains the offering while
`generateFileSet` omits its course, classes and enrollments.

On an offering, `grades` controls eligibility and `gradeAllocations` fixes
seat counts. Use `gradeWeights: { "09": 3, "10": 1 }` to prefer a 3-to-1
split where seats are flexible. An omitted weight defaults to one.
A weight cannot make an ineligible student eligible.

## Plan student enrollments

Each student takes one section of every scheduled course offered for their grade by default. The generator shuffles students separately for each course using the district seed, then fills the least occupied sections. The planner starts with balanced sections. Fixed seats and period availability can affect the final sizes.

### 1. Set the course load and seat limit

Save this as `schedule.json`. Put the settings under `defaults` to apply them district-wide or directly on a school to override them. In the web harness, open **School details** and use **Courses per student**, **Maximum class size** and **When classes fill up**.

```json
{
  "seed": 42,
  "defaults": {
    "maxClassSize": 3,
    "coursesPerStudent": 1,
    "classSizePolicy": "add-sections",
    "maxClassesPerTeacher": 2,
    "teacherCapacityPolicy": "add-teachers"
  },
  "schools": [{
    "counts": { "students": 11, "teachers": 1, "admins": 0, "parentsPerStudent": 0 },
    "courses": [{ "title": "Local History", "sections": 3 }]
  }]
}
```

### 2. Preview and generate

```ts
import { readFileSync } from "node:fs";
import { generateFileSet, resolveConfig } from "@nicelion/oneroster-generator";

const config = JSON.parse(readFileSync("schedule.json", "utf8"));
const plan = resolveConfig(config);
if (!plan.valid) throw Error(JSON.stringify(plan.diagnostics));
const { classes, teachers } = plan.data.schools[0]!.counts;
console.log(classes, teachers); // 4 2
const roster = generateFileSet(config);
if (!roster.valid) throw Error(JSON.stringify(roster.diagnostics));
const students = roster.data.files["enrollments.csv"]!.rows.filter(row => row.role === "student");
console.log(students.length); // 11
const teaching = roster.data.files["enrollments.csv"]!.rows.filter(row => row.role === "teacher");
console.log(teaching.length, new Set(teaching.map(row => row.userSourcedId)).size); // 4 2
```

Eleven students need four sections at three seats per section. The original teacher can cover two sections, so the generator adds one teacher. Changing `teacherCapacityPolicy` to `skip` keeps all 11 student enrollments and leaves two sections unstaffed.

### 3. Choose what happens when seats run out

Change `classSizePolicy` and rerun the same example. The maximum counts students in each section.

| Policy | Result for 11 students, 3 sections and 3 seats per section |
| --- | --- |
| `overfill` | Keep three sections and enroll all students in groups of 4, 4 and 3. |
| `add-sections` | Grow to four sections of 3, 3, 3 and 2. Even an explicit positive section count can grow. |
| `skip` | Fill the nine seats. The two remaining students stay in the roster without this enrollment. |
| `error` (default) | Return a `class_capacity` diagnostic. Generation produces no partial roster. |

For 125 students required to take Biology in four sections capped at 30,
`resolveConfig` reports `class_capacity` with `expected: 125`, `actual: 120`
and `missingSeats: 5`. Inspect `proposedChanges` to compare five sections,
a largest class of 32, or five students left out of Biology. Selecting a
remedy produces a warning with `appliedPolicy`. Set district-level
`strictWarnings: ["class_capacity"]` to block generation on that warning.
Explicit grade allocations and exact class sizes remain constraints.

Leave `maxClassSize` unset for unlimited seating. Set it to a positive integer to activate the policy. Leave `coursesPerStudent` unset for all eligible courses or set it to a nonnegative integer. Zero creates no automatic student enrollments. A request for more distinct courses than a student's grade offers returns `insufficient_courses`. Extra sections of the same course cannot satisfy that request. A course with zero sections stays unscheduled.

### 4. Override a student's schedule

Add this `overrides` object inside a school. Indexes start at zero. The first student takes the second section of the first course, the second takes no courses, and the third takes the first course in any available section.

```json
{
  "overrides": {
    "students": [
      { "index": 0, "enrollments": [{ "courseIndex": 0, "sectionIndex": 1 }] },
      { "index": 1, "enrollments": [] },
      { "index": 2, "enrollments": [{ "courseIndex": 0 }] }
    ]
  }
}
```

An explicit list replaces the student's entire automatic schedule. A course must be scheduled, grade-eligible and listed at most once. Section indexes refer to the original sections within that course. Fixed section requests reserve seats first. If too many requests specify one section, `overfill` accepts them, `skip` drops the excess in input order, and the other policies report a conflict. Omit `sectionIndex` to allow automatic placement in added sections.

These settings apply during baseline generation. Dated arrivals and transfers continue to use their explicit class IDs. Saved snapshots keep their existing enrollments.

## Course plans

Use the same JSON settings for `generate --config` or `generateFileSet`. In the harness, edit the class target and individual course rows in School details.

```ts
import { resolveConfig } from "@nicelion/oneroster-generator";

const plan = resolveConfig({
  schools: [{
    counts: { classes: 5 },
    courses: [
      { title: "Drawing", subjects: ["Art"], terms: ["Fall Term"] },
      { sections: 4 }
    ]
  }]
});
if (plan.valid) {
  const school = plan.data.schools[0]!;
  console.log(school.courses.map(course => course.sections)); // [3, 4]
  console.log(school.counts.classes); // 7
}
```

The course list fixes the course count. A school list replaces the complete district list in `defaults.courses`. The generator distributes five classes across two courses as three and two. Setting the second course to four replaces only its share. Zero sections keeps the course without classes. An empty course list requires a zero class target.

Leave both the title and subjects blank to select a course from the SCED 13.0 catalog in `@nicelion/sced-utils`. This also works when you omit the entire list. The seed and school position make the selection repeatable. Each school draws distinct codes until the available choices run out. Selection rotates through the grades offered at each school, using the inherited district grades when the school omits them.

In the example, the first course keeps the local title and subject. The second gets a SCED title and four classes. Inspect `school.courses[1]?.scedCode` to see its five-digit code before writing the roster.

| Input | Generated course |
| --- | --- |
| `{ scedCode: "02052" }` | Algebra I for eligible grades. Use `listScedCourses(grades)` to find available definitions. |
| `{}` | A SCED course and its subject area |
| `{ subjects: ["Mathematics"] }` | A SCED mathematics course |
| `{ title: "Local History" }` | The supplied title, also used as the subject |
| `{ title: "Studio", subjects: ["Art", "Design"] }` | The supplied title and both subjects |

A single matching subject area narrows the selection. With multiple or unrecognized subjects and no title, the generator preserves those subjects and uses a local title such as `Course 2`. OneRoster separates subjects with commas, so the generator removes commas from SCED subject labels. For a custom title containing commas, supply subjects explicitly or the subject list stays empty.

In `courses.csv`, a SCED selection uses the five-digit code as `courseCode` and the two-digit area as `subjectCodes`. Each class inherits the course’s subjects and codes. Follow `enrollments.csv` → `classSourcedId` → `classes.csv` → `courseSourcedId` → `courses.csv` to find a student’s course. Changing a title leaves those links intact.

Each class inherits its course's terms, then the school's or district's selection when omitted. A single calendar term is selected automatically.

### Match courses to school grades

For an explicit `scedCode`, set `allowGradeMismatch: true` to use all offered school grades when none match the course. Automatic selections always respect grade eligibility.

Set `grades` on a school to limit automatic SCED selection. The generator uses the exact list, including gaps. For example, this school offers grades 6 and 8.

```json
{
  "schools": [{
    "grades": ["06", "08"],
    "courses": [{ "subjects": ["Mathematics"] }, { "subjects": ["Mathematics"] }]
  }]
}
```

The two courses are Mathematics (grade 6) with code `02036` and Mathematics (grade 8) with code `02038`. Each course and its classes list only the matching grade. During baseline generation, sixth graders enroll in the grade 6 classes and eighth graders in the grade 8 classes. Explicit course titles remain available to all grades at the school.

SCED provides titles and codes. The generator uses these conventions for synthetic data.

- Early childhood (`EC`), pre-kindergarten (`PK`), kindergarten (`KG`) and grades `01`–`08` prefer titles labeled for that grade. Broader options include primary, middle years and prior-to-secondary courses.
- Grades `09`–`12` can draw from courses without a grade label. Explicit grade and year labels narrow the choices. The generator reserves AP, upper-level IB and calculus courses for grades 11–12.
- If a requested subject or grade has no eligible match, the generator uses a local title such as `Course 1` and keeps supplied subjects. A small matching pool can repeat once exhausted.

Use `resolveConfig` to inspect each planned course’s `grades` and `scedCode`. These defaults apply when generating a new roster. Existing snapshots keep their saved records.


## Grades and departures

Use these operations in a dated scenario. Each selection uses active memberships on the source snapshot. A transfer or staff change in the same scenario cannot silently change who leaves.

```ts
const proposal = district.preview({
  effectiveDate: "2025-10-01",
  modifiedAt: "2025-10-01T12:00:00.000Z",
  operations: [
    { kind: "advance-grade", users: { ids: ["student-1", "student-3"] } },
    { kind: "graduation", users: { ids: ["student-4"] } },
    { kind: "departure", users: { role: "teacher", count: 1, seed: 42 } }
  ]
});
```

Advancement moves each current grade one step through `defaults.grades` or the supplied `gradeOrder`. Use distinct labels in progression order with numeric grades ascending. An unknown grade fails the scenario. A student in the final grade requires an explicit choice. Select them for graduation or leave them out of advancement. Graduation samples only active students in the final grade.

Graduation and departure retain the person and their history, disable access, and end active roles and in-term enrollments on the effective date. Use `access` alone to preserve assignments. A departure conflicts with transfers, class changes, staff changes, advancement or enabling access for the same person.

## Bulk omission tests

Use `generateBulkOmission` to test how a receiver treats a user missing from one authoritative bulk package. First confirm the receiver has seen that ID. The harness checks saved ordinary bulk exports for the district. The generator checks that the selected snapshot contains the user and returns `unknown_record` if absent.

```ts
import { generateBulkOmission, type Snapshot } from "@nicelion/oneroster-generator";
import { createOneRoster } from "@nicelion/oneroster";

function omissionZip(source: Snapshot, publishedUserId: string) {
  const result = generateBulkOmission(source, publishedUserId);
  if (!result.valid) throw new Error(JSON.stringify(result.diagnostics));
  const { roster, changes, summary } = result.data;
  const zip = createOneRoster({ version: "1.2" }).write(roster, "zip");
  if (!zip.valid) throw new Error(JSON.stringify(zip.diagnostics));
  return { changes, summary, bytes: zip.data };
}
```

Review the removed user, roles and enrollments and any repaired agent references in `changes`. The generator validates the complete copy and rejects dangling references. The source revision, reserved IDs, deletion history and subsequent deltas stay unchanged. Save the intended omissions, source revision and ZIP together for byte-identical retries.

## Staff role changes

Use `staff-role-change` in a dated scenario. Supply the existing `userId`, the active school or district `sourceRoleId`, and a different staff `replacementRole`. The new role inherits the organization and scheduled end. Replacing a primary role demotes the ended row to secondary while preserving its ID. The user and their access stay unchanged.

Include a `teachingAssignments` entry such as `{ enrollmentId: "assignment-1", action: "continue" }` for every active teacher enrollment across the person's schools, or an empty array if none are active. Both enrollment and class term must be active on the effective date. A teacher becoming a principal can keep selected classes. Use `"end"` for each assignment that should end on that date. The generator rejects missing or duplicate decisions, overlapping replacement roles, and attempts to end an assignment on its start date.

## Explicit user identity changes

Use `{ kind: "change-email", userId, email }` or `{ kind: "change-username", userId, username }` for independent edits. Explicit values keep their spelling. Case-insensitive duplicates fail unless the user's primary school or district permits duplicates.

To test how the receiver handles a new sourced ID, declare the expected behavior in the scenario. Review `changes` before committing.

```ts
const result = district.preview({
  effectiveDate: "2025-10-01",
  modifiedAt: "2025-10-01T12:00:00.000Z",
  operations: [{
    kind: "replace-user-id",
    userId: "student-1",
    newSourcedId: "0007",
    receiverExpectation: "Retire student-1 and link 0007 to the same parent."
  }]
});
if (result.valid) console.log(result.data.changes);
```

Replacement preserves the username, email and external identifiers. It updates family links, roles and enrollments, including ended assignments. The previous user row is retained for deletion in a delta and its ID stays reserved. A conflicting ID or an unsupported reference from an imported file such as demographics rejects the whole scenario. Receiver expectations remain part of the scenario for comparison with actual importer observations.

## Portable roster simulations

Use `simulationVersions` once when authoring the JSON. Keep the saved pins when replaying it. The generator checks the schema and the installed generator, CSV binding and Faker versions before creating records.

```ts
import { runSimulation, simulationVersions, type Simulation } from "@nicelion/oneroster-generator";

const recipe: Simulation = {
  schemaVersion: 1,
  versions: simulationVersions,
  start: { kind: "generate", config: { seed: 42, schoolCount: 2 } },
  steps: [{
    effectiveDate: "2025-10-02",
    modifiedAt: "2025-10-02T12:00:00.000Z",
    operations: [{
      kind: "access", enabledUser: "false",
      users: { role: "student", count: 2, seed: 7 }
    }],
    expect: { "users.csv": { updated: 2 } }
  }]
};

const result = runSimulation(recipe);
if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
if (result.data.mismatches.length) throw Error(JSON.stringify(result.data.mismatches));
console.log(result.data.steps[0]?.resolvedOperations, result.data.final.roster);
```

Pass the result of `JSON.parse` directly to `runSimulation` for a downloaded document. To branch from a saved revision, supply `start: { kind: "snapshot", snapshot: result.data.final }`. The snapshot includes effective settings, records and reserved IDs. Each step accepts a scenario, including settings changes, and optional per-file counts for `added`, `updated`, `removed` and `unchanged`. Only supplied counts are checked. An optional `expectRevisionId` checks the full snapshot digest. For group operations, include `users.resolvedIds` from the preview alongside the criteria to verify the exact ordered selection. The harness records both checks automatically.

An invalid step returns diagnostics without partial state. A valid run exposes all previews and any assertion mismatches. Observations from the receiver stay in the harness. Retrieve saved ZIPs separately for byte-identical delivery.

## Exchange family details

Standard exports carry agent links and school roles. To include either toolkit extension in `users.csv`, enable its flag in the district configuration.

```ts
const district = createDistrict({
  families: { mode: "realistic", metadata: { relationships: true, ids: true } }
});
```

- `relationships` adds `metadata.familyRelationships` to students. The JSON object maps linked adult IDs to known labels, for example `{"parent-1":"mother"}`.
- `ids` adds `metadata.familyIds` to family members. The JSON array holds one primary family ID for a student and can hold several IDs for an adult.

`importBaseline` preserves links and supplied metadata. It groups users only by explicit family IDs. Labels without memberships remain on the student row. A single school responsibility or a matching role and unambiguous label can identify a link’s role. Composition and guardianship remain unknown. Resolve ambiguous roles with `set-family-link` before changing attendance, removing the link or using that student as the template for an arrival. Save the snapshot to retain precise details.

For a student without membership, supply a new or existing `familyId` on `set-family-link`, or use `link-sibling` to join a known sibling’s family. Neither operation copies other children’s links. Family preferences can also be supplied to `importBaseline` or patched with a dated `settings` operation. Explicit reservations apply only during baseline generation.

## Enroll siblings

In realistic mode, `generateStudents` makes a seeded choice for each arrival. Set
`families.existingFamilyProbability` between 0 and 1 to change the default 20%
chance of joining a family with one to seven students. If none qualify, the
student starts a new family. Supply a strategy to control that choice.

```ts
const sibling = generateStudents({
  school: "west", count: 1,
  family: { strategy: "existing", familyId: "family-1" }
});

const proposal = district.preview({
  effectiveDate: "2025-10-01",
  modifiedAt: "2025-10-01T12:00:00.000Z",
  operations: [sibling]
});
```

Choose `{ strategy: "new" }` to start a separate family for each student or
`{ strategy: "automatic" }` for the default. An existing family supplies the
first sibling's surname and individual links with known roles. A surname
override takes precedence. An explicit `parentsPerStudent` count creates
a separate family and cannot be combined with a strategy.

### Shared teachers and visiting students

Link existing school positions with district settings. Each school and host offering needs a numeric `settingsId`. Position and section indexes start at zero.

```json
{
  "sharedTeachers": [{
    "home": { "schoolSettingsId": 20, "index": 1 },
    "hosts": [{ "schoolSettingsId": 10, "index": 1 }],
    "scope": [10, 20]
  }],
  "visitingStudents": [{
    "schoolSettingsId": 20, "index": 0, "hostSchoolSettingsId": 10,
    "enrollments": [{ "courseSettingsId": 2, "sectionIndex": 0 }]
  }]
}
```

Use assignment overrides at each school to pin the teacher to Music. Set personal fields only at the home school. Each school counts its teaching positions, and the district emits one user with roles in both schools. Sharing requires an explicit list of permitted schools or `"scope": "district"`. A classroom or departmental core assignment blocks sharing unless the entry includes `"allowCore": true`.

List one visit per student and host with all requested sections. The visitor counts toward class size at the host and toward student headcount only at the primary school.

### Generate in the background

In Node, `await generateBaselineAsync(config, { signal, onProgress })` returns the same validated snapshot as `generateBaseline(config)`. Progress reports the current phase and the total number of staged rows. Pass an AbortController’s signal to cancel even during synchronous planning or validation.

For incremental output, supply `onBatch({ file, rows })` and optionally `batchSize` (default 1,000). Each write finishes before the next batch starts. Append rows in arrival order within each file, with mode `bulk`. The successful result contains the remaining snapshot fields plus `manifest`. The worker resolves shared people, family relationships, addresses and visiting placements before emitting rows. It retains the district for full validation and hashing, so worker memory still grows with roster size.

Keep all writes in a private staging area. Publish only after the promise resolves with `valid: true`. Discard staged rows on diagnostics that invalidate the result, cancellation or a failed write. Cancellation rejects with the signal’s reason. Pass the signal through to any pending write so that it can also stop.
