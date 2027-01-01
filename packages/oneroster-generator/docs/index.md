---
slug: /generator
sidebar_label: Roster generator
sidebar_position: 1
---

# Generate a synthetic roster in TypeScript

Use `@nicelion/oneroster-generator` to create synthetic OneRoster 1.2 records for integration tests. This walkthrough builds **cedar.zip** for two schools, then reads it back to check the users and enrollments.

## How it works

1. `resolveConfig` checks a district configuration and shows the settings each school inherits. This optional preview creates no records.
2. `generateFileSet` creates and validates linked records in memory. With the same settings, seed and package versions, you get the same records.
3. `createOneRoster` from `@nicelion/oneroster` gives you the CSV writer and parser. The writer produces ZIP bytes. Your application decides where to save them.

Check `valid` before reading `data` at each step. Inspect `diagnostics` for errors and warnings. If a test only needs records, stop after generation and use `roster.data.files`. For a district that changes over time, start with `createDistrict` and save its snapshot.

For a terminal-only walkthrough, see the [CLI guide](../../oneroster-cli/docs/index.md). For type definitions, see the [generator API reference](./api/index.md).

To see how a roster changes over time, [export the same simulation in bulk and delta modes](#replay-a-transfer-and-arrival).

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

## Save and resume a district

Use [generateBaseline](./api/functions/generateBaseline.md) for a single immutable snapshot or [createDistrict](./api/functions/createDistrict.md) to start a session. Persist the entire snapshot. Each call to [openDistrict](./api/functions/openDistrict.md) validates the saved bulk roster, settings, reservations and revision history, then opens a separate branch without generating records.

```ts
import { createDistrict, openDistrict } from "@nicelion/oneroster-generator";
import { createOneRoster } from "@nicelion/oneroster";

const district = createDistrict({ schools: [{ name: "East", sourcedId: "001" }] });
if (!district.valid) throw Error(JSON.stringify(district.diagnostics));
const saved = JSON.stringify(district.data.current);
const reopened = openDistrict(JSON.parse(saved));
if (!reopened.valid) throw Error(JSON.stringify(reopened.diagnostics));
const next = reopened.data.previewUserId("student", "001");
const zip = createOneRoster({ version: "1.2" }).write(reopened.data.current.roster, "zip");
```

The snapshot keeps explicit overrides in `config`, effective values in `settings` and issued IDs in `reservations`. Previewing an ID consumes no reservation. Revision zero has no parent. Use `revisionId` to identify a revision across branches. This SHA-256 checksum covers the saved state, including the parent and ordered ancestor IDs. It detects accidental changes and provides no authentication. Nested values are frozen. Use `structuredClone` for a mutable export copy.

## Import an existing bulk district

Pass a successful parse or an authored file set to [importBaseline](./api/functions/importBaseline.md). Supply explicit generation settings for future records. Use `{}` to choose the defaults. School overrides use existing sourced IDs.

```ts
import { importBaseline, openDistrict } from "@nicelion/oneroster-generator";
import { createOneRoster } from "@nicelion/oneroster";

function resume(bytes: Uint8Array) {
  const parsed = createOneRoster({ version: "1.2" }).parse(bytes);
  if (!parsed.valid) throw Error(JSON.stringify(parsed.diagnostics));
  const baseline = importBaseline(parsed.data, {
    seed: 17, schools: { "002": { domain: "east.example.org" } }
  }, { "users.csv": ["student-9"] });
  if (!baseline.valid) throw Error(JSON.stringify(baseline.diagnostics));
  return openDistrict(baseline.data);
}
```

Import validates all bulk references and requires one district with at least one school. Each school must trace its parent chain to that district. Manifest-only, delta, mixed-mode and incomplete inputs fail without a snapshot. The snapshot preserves existing records, additional supported files, metadata and publisher name and code. The writer rebuilds file declarations. Import cannot recover columns discarded during parsing.

The optional third argument lists previously issued IDs by filename, including retired IDs. The generator combines this history with live IDs. Omit it when the history is unknown. The result then includes an `incomplete_id_history` warning and the snapshot retains `incompleteIdHistory: true`. Earlier deletions cannot be inferred from the current records.

## Preview a record deletion

Use the filename and sourced ID to identify the record. Inspect the proposed removals and repairs before committing.

```ts
import { createDistrict } from "@nicelion/oneroster-generator";

const start = createDistrict({ schools: [{ counts: { students: 2, parentsPerStudent: 1 } }] });
if (!start.valid) throw Error(JSON.stringify(start.diagnostics));
const session = start.data;
const proposal = session.preview({
  effectiveDate: "2025-10-02",
  modifiedAt: "2025-10-02T12:00:00.000Z",
  operations: [{ kind: "delete", file: "users.csv", sourcedId: "student-1" }]
});
if (!proposal.valid) throw Error(JSON.stringify(proposal.diagnostics));
console.log(proposal.data.summary, proposal.data.changes);
const saved = session.commit(proposal.data);
if (!saved.valid) throw Error(JSON.stringify(saved.diagnostics));
console.log(saved.data.deletions);
```

Deleting a user removes their roles and enrollments, including ended assignments. Other users keep their records and lose only the deleted agent link. Each removal retains the last complete row, modification timestamp and source revision in `deletions`. Its ID stays reserved after reopening. Disabling access keeps the user and assignments. A bulk omission affects a single export.

The [delete operation](./api/interfaces/RecordDeletion.md) accepts any of the seven generated files. Deleting a course removes its classes and their enrollments. Removing a session clears optional year and parent links and removes classes left without terms. Deleting a school removes its settings, roles and schedule, clears primary organization links and moves child organizations to its parent. Delete dependent users first if they would lose their last role. The district itself must remain.

The CSV binding checks the resulting roster. If an imported file such as `demographics.csv` still refers to a removed user, the diagnostic identifies the file and the scenario fails atomically. Unaffected additional files remain intact.

## Share a district configuration

Use the same JSON with the CLI and TypeScript. The web harness maps the district editor into this shape before generating the baseline. From the repository root, run `pnpm --dir packages/oneroster-cli exec node dist/cli.js generate --config ../oneroster-generator/examples/two-schools.json --out /tmp/cedar.zip` after building the workspace.

```ts
import { resolveConfig, generateFileSet, type DistrictConfig } from "@nicelion/oneroster-generator";

const config: DistrictConfig = {
  seed: 401,
  systemName: "Cedar Schools",
  systemCode: "001",
  district: { name: "Cedar Schools", sourcedId: "001" },
  defaults: {
    emails: { student: "{role}.{sourcedId}@{domain}" },
    counts: { students: 1, teachers: 1, admins: 0, parentsPerStudent: 0, courses: 1, classes: 2 }
  },
  schools: [
    { name: "Cedar North", sourcedId: "002" },
    { name: "Cedar South", sourcedId: "003", counts: { students: 2 } }
  ]
};
const preview = resolveConfig(config);
if (!preview.valid) throw Error(JSON.stringify(preview.diagnostics));
console.log(preview.data.schools.map(s => s.counts.students)); // [1, 2]
const roster = generateFileSet(config);
if (!roster.valid) throw Error(JSON.stringify(roster.diagnostics));
console.log(roster.data.files["users.csv"]?.rows.length); // 5
```

[resolveConfig](./api/functions/resolveConfig.md) checks unknown JSON and previews effective school settings without creating records. Start with seed 42, two unnamed schools and per-school defaults of 100 students, 10 teachers, two administrators, two parents per student, six courses and 12 classes. District `defaults` apply before individual school settings. Counts merge by key, zero is preserved, and lists such as `grades` and `courses` replace inherited lists. A supplied organization `sourcedId` takes precedence over generated IDs. Each generation call has its own seeded random stream.

Specify either an exact `schools` list (including an empty list) or `schoolCount` for unnamed schools (0 to 10,000). Schools accept `name`, `sourcedId`, `abbreviation`, and the same settings as `defaults`. Use `domain` to replace example.edu and `grades` to replace grades 09 through 12. Use `idPrefixes.student` to change the default `student-1` prefix, or `idFormats.student` for sequences, UUIDs or templates.

[generateFileSet](./api/functions/generateFileSet.md) also accepts `{ districts: [config, { schoolCount: 1 }] }` for one exchange. All supplied publisher fields (`systemName` and `systemCode`) must agree. Pass `{ mode: "delta", files: ["users"] }` as the second argument for a partial synthetic delta. Check the returned diagnostics even on success for standalone reference warnings.

Both calls return `valid` and `diagnostics`, with `data` only on success. Configuration errors identify the field, for example `schools[0].counts.students`. Basic configuration codes include `unknown_key`, `invalid_value`, and `conflicting_input`. Generation also reports CSV binding diagnostics.

## Change conventions for future records

Apply a [settings operation](./api/interfaces/SettingsChange.md) to a saved district. The example changes the default email domain and gives one school its own domain. Use the saved school `sourcedId` as the key, including leading zeroes.

```ts
import { createDistrict, openDistrict } from "@nicelion/oneroster-generator";

const session = createDistrict({ schools: [{ sourcedId: "002" }, { sourcedId: "001" }] });
if (!session.valid) throw Error(JSON.stringify(session.diagnostics));
const before = session.data.current;
const edit = session.data.apply({
  effectiveDate: "2025-11-01",
  modifiedAt: "2025-11-01T00:00:00.000Z",
  operations: [{
    kind: "settings",
    settings: {
      defaults: { domain: "new.test", emails: { student: "{sourcedId}@{domain}" } },
      schools: { "001": { domain: "west.test" } }
    }
  }]
});
if (!edit.valid) throw Error(JSON.stringify(edit.diagnostics));
console.log(edit.data.settings.schools.map(s => s.domain)); // ["new.test", "west.test"]
const original = openDistrict(before);
```

The new revision keeps every roster row, modification fact and ID reservation. Use `generateStudents`, `generateParents` or `generateStaff` directly in a scenario to preview and save arrivals under the revised conventions. Continue the example by previewing one student and a linked parent at school `001` without assigning any classes.

```ts
import { generateStudents } from "@nicelion/oneroster-generator";

const proposed = session.data.preview({
  effectiveDate: "2025-11-12",
  modifiedAt: "2025-11-12T12:00:00.000Z",
  operations: [generateStudents({ school: "001", count: 1, grade: "10", parentsPerStudent: 1 })]
});
if (proposed.valid) console.log(proposed.data.createdIds, proposed.data.changes);
```

Duplicate names use the saved collision policy across existing users and earlier arrivals. Ineligible grades, roles, schools or classes reject the batch without consuming IDs. Opening the earlier snapshot restores its previous conventions. Omitted settings keep their values, keyed counts, templates and ID rules merge by key, and lists replace previous lists. Explicit school preferences continue to override district defaults. Unknown schools and invalid settings fail the whole scenario.

## Assign teachers to sections

The generator staffs each school after student enrollment determines the final section count. It balances the number of classes across teachers, keeping sections of the same course together where workloads allow. When a teacher needs another course, the planner prefers a matching subject from SCED or your own course data. The district seed breaks ties. Each staffed class has one primary teacher, and teachers use no student seats.

### 1. Set the starting staff and workload limit

Set `counts.teachers` to the starting staff size. Set `maxClassesPerTeacher` to a positive number of sections across the school year. Omit the maximum for unlimited classes. Both settings and the capacity policy can be set in district `defaults` or on an individual school.

### 2. Choose a capacity policy

Set `teacherCapacityPolicy` alongside `maxClassesPerTeacher`. Each setting inherits independently. For example, a school can raise its limit and keep the district’s policy.

| Policy | Result |
| --- | --- |
| `error` | Stop with a `teacher_capacity` diagnostic. This is the default when a maximum is set. |
| `overload` | Distribute extra classes across existing teachers. Requires at least one teacher when there are classes. |
| `add-teachers` | Generate enough additional teachers to cover every section within the maximum. |
| `skip` | Keep classes and student enrollments, leaving excess sections without a teacher. This preserves zero-teacher schools when no limit or policy is set. |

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

The generator plans a school’s classes for the full year. Two classes can share a period if their terms do not overlap or they have no students or teachers in common. The generator checks term dates even when the terms have different names. The same seed and settings reproduce the schedule.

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
4. Try `error` or `add-sections`. Both report a conflict because the student needs two different periods. A second section in the same period cannot help. Set `periodsPerDay` to 2 to fit both classes.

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
| `{}` | A SCED course and its subject area |
| `{ subjects: ["Mathematics"] }` | A SCED mathematics course |
| `{ title: "Local History" }` | The supplied title, also used as the subject |
| `{ title: "Studio", subjects: ["Art", "Design"] }` | The supplied title and both subjects |

A single matching subject area narrows the selection. With multiple or unrecognized subjects and no title, the generator preserves those subjects and uses a local title such as `Course 2`. OneRoster separates subjects with commas, so the generator removes commas from SCED subject labels. For a custom title containing commas, supply subjects explicitly or the subject list stays empty.

In `courses.csv`, a SCED selection uses the five-digit code as `courseCode` and the two-digit area as `subjectCodes`. Each class inherits the course’s subjects and codes. Follow `enrollments.csv` → `classSourcedId` → `classes.csv` → `courseSourcedId` → `courses.csv` to find a student’s course. Changing a title leaves those links intact.

Each class inherits its course's terms, then the school's or district's selection when omitted. A single calendar term is selected automatically.

### Match courses to school grades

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

## Plan an academic calendar

Pass this JSON to `resolveConfig` or save it as `calendar.json` and run `pnpm exec oneroster generate --config calendar.json --out year.zip`.

```json
{
  "calendar": {
    "title": "2027–28",
    "startDate": "2027-08-01",
    "endDate": "2028-07-01",
    "terms": [
      { "title": "Fall", "startDate": "2027-08-01", "endDate": "2027-12-21" },
      { "title": "Spring", "startDate": "2028-01-08", "endDate": "2028-06-20" }
    ]
  },
  "defaults": { "terms": ["Spring"] },
  "schools": [{ "courses": [{ "title": "Art" }, { "title": "Math", "terms": ["Fall", "Spring"] }] }]
}
```

The preview shows the calendar, the inherited Spring assignment for Art and the two terms selected for every Math section. A school can replace `defaults.terms` with its own `terms` list. A single term applies automatically. With multiple terms, classes need an explicit selection at one of these levels (`ambiguous_term`). Match unique titles exactly and list each once (`invalid_term`).

Dates use YYYY-MM-DD, with inclusive starts and exclusive ends. The year and each term must start before they end. Terms must fit within the year (`invalid_calendar`). The four-digit `calendar.year` defaults to the year of the end date, here `"2028"`. Omitting the calendar retains August 1, 2025 through June 30, 2026 with Fall Term ending December 20, 2025, both end dates exclusive. Supply term dates when moving the year outside that range.

### Copy a schedule into a new year

Use `create-school-year` alone to append a year and its terms. To copy classes in the same revision, put the calendar first and select destination terms by zero-based index. For example, given a district with one school year and a scheduled first term, copy those sections to the following autumn.

```ts
const [source, term] = district.current.roster.files["academicSessions.csv"]!.rows;
const proposal = district.preview({
  effectiveDate: "2026-07-01", modifiedAt: "2026-07-01T12:00:00.000Z",
  operations: [
    {
      kind: "create-school-year", title: "2026–27", startDate: "2026-08-01", endDate: "2027-07-01",
      terms: [{ title: "Autumn", startDate: "2026-08-01", endDate: "2026-12-20" }]
    },
    {
      kind: "copy-class-schedule", sourceYearId: source!.sourcedId,
      destination: {
        kind: "created",
        termMappings: [{ sourceTermId: term!.sourcedId, destinationTerms: [0] }]
      }
    }
  ]
});
if (proposal.valid) district.commit(proposal.data);
```

For a saved year use `destination: { kind: "saved", yearId, termMappings }` with destination term IDs. The preview records this form in `resolvedOperations` for either route. The harness orders legacy schedule-first submissions before calling the generator.

A scenario can add one calendar. Source and destination years must differ. Each mapping must connect terms of those years and the selection must include at least one class. Only mapped sections and their courses receive fresh IDs. The new year, terms, courses and classes use the configured ID formats or prefixes. A section mapped to several terms stays one section. Subjects, school links and earlier schedules remain intact. Placement and grade advancement are separate operations.

## Generate records in memory

```sh
pnpm add -D @nicelion/oneroster-generator
```

```ts
import { generateFileSet } from "@nicelion/oneroster-generator";

const result = generateFileSet({ seed: 42 });
if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
const roster = result.data;
console.log(roster.files["orgs.csv"]?.rows.map(org => org.name));
```

Browse the [generator API reference](./api/index.md) for all configuration types. To generate a ZIP from the terminal, use the [command-line tool](../../oneroster-cli/docs/index.md).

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

### Simulation format and checks

The [simulation document](./api/interfaces/Simulation.md) has `schemaVersion: 1`, `versions`, `start` and ordered `steps`. Copy [simulationVersions](./api/variables/simulationVersions.md) when authoring a new document. Keep the exact generator, CSV binding and Faker versions when sharing it. Version mismatches fail before execution.

Start with `{ kind: "generate", config }` or `{ kind: "snapshot", snapshot }`. A harness download starts at the saved baseline or the most recent revision lacking complete replay metadata. Each [step](./api/interfaces/SimulationStep.md) includes `effectiveDate`, UTC `modifiedAt` and ordered `operations`. Save `users.resolvedIds` with group criteria to verify selections. Optional `expect` counts are keyed by filename, for example `{"users.csv":{"added":1}}`. Only supplied fields are checked. Use `expectRevisionId` to check the full digest.

Invalid input returns diagnostics. A valid execution reports unmet expectations separately in `mismatches`. Either failure exits the CLI with status 1. Compare parsed rows for replay equivalence and keep the original ZIP for exact retries. Receiver observations remain separate.

## Export changes between snapshots

Use [generateDelta](./api/functions/generateDelta.md) for two saved snapshots or `district.deltaSince(previous)` for a session. The receiver must have the records in the earlier snapshot. The revisions can be several scenarios apart.

```ts
import { generateDelta, type Snapshot } from "@nicelion/oneroster-generator";
import { createOneRoster } from "@nicelion/oneroster";

function exportChanges(previous: Snapshot, current: Snapshot) {
  const delta = generateDelta(previous, current);
  if (!delta.valid) throw new Error(JSON.stringify(delta.diagnostics));
  const receiver = createOneRoster({ version: "1.2", receiverSnapshot: previous.roster });
  return receiver.write(delta.data, "zip");
}
```

Both snapshots must pass full validation. Comparing sibling branches or reversing the interval fails with `unrelated_revisions`. The generator checks the delta against the earlier roster. Additions, updates and ended assignments carry `active` with their latest modification time. Explicit removals and cascades carry the last complete row with `tobedeleted` and the deletion time. A missing timestamp or unexplained disappearance causes `missing_history`.

Identical, reverted and newly added then removed rows contribute nothing. An omitted list and an empty list both produce a blank CSV field and compare as equal. Equal revisions and settings-only changes produce a manifest-only exchange. Store the ZIP and both revision IDs to retry with identical bytes.

## Test a partial delta

Generate a baseline and a second file set using identical district settings. Supply the baseline as a receiver snapshot so references to omitted classes and schools can resolve.

```ts
import { createOneRoster } from "@nicelion/oneroster";
import { generateFileSet } from "@nicelion/oneroster-generator";

const settings = { seed: 17, defaults: { counts: { students: 5 } } };
const baseline = generateFileSet(settings);
if (!baseline.valid) throw Error(JSON.stringify(baseline.diagnostics));
const changes = generateFileSet(settings, {
  mode: "delta",
  files: ["users", "enrollments"]
});

if (!changes.valid) throw Error(JSON.stringify(changes.diagnostics));
const api = createOneRoster({ version: "1.2", receiverSnapshot: baseline.data });
const result = api.write(changes.data, "zip");
if (!result.valid) throw new Error(JSON.stringify(result.diagnostics));
console.log(result.referenceCheck); // receiver
```

Selection happens after ID allocation. You can use `"users"` or `"users.csv"`. The generator omits empty files and returns diagnostics for unsupported selectors. A partial bulk selection can fail validation if you leave out referenced files.

Generated deltas include **every generated row in the selected files**, marked `active` with the fixed timestamp `2026-01-01T00:00:00.000Z`. To model a real change, save the baseline and [export changes between snapshots](#export-changes-between-snapshots). Changing counts and regenerating can shift ordinal IDs.

## Check a receiver's error handling

Use [`createInvalidExport`](./api/functions/createInvalidExport.md) only for tests. Start with the named CSVs or ZIP bytes returned by a successful binding write. The generator checks that exchange, changes a separate copy of its serialized cells, and parses the new artifact with the same reference policy.

```ts
import { createOneRoster } from "@nicelion/oneroster";
import { createInvalidExport } from "@nicelion/oneroster-generator";

const binding = createOneRoster({ version: "1.2" });
const zip = binding.write({
  files: {
    "orgs.csv": { mode: "bulk", rows: [
      { sourcedId: "001", type: "district", name: "Lake" },
      { sourcedId: "002", type: "school", name: "East", parentSourcedId: "001" }
    ] }
  }
}, "zip");
if (!zip.valid) throw new Error(JSON.stringify(zip.diagnostics));

const fixture = createInvalidExport(zip.data, [{
  kind: "missingReference", file: "orgs.csv", sourcedId: "002", field: "parentSourcedId"
}]);
if (!fixture.valid) throw new Error(JSON.stringify(fixture.diagnostics));
console.log(fixture.data.expected, fixture.data.observed);
console.log(binding.parse(fixture.data.artifact).valid); // false
console.log(binding.parse(zip.data).valid); // true
```

Target a row by filename and exact `sourcedId`. Choose `duplicateId` to append a duplicate or `invalidRole` to replace its role. For `missingReference`, `missingRequiredField`, and `invalidDate`, also name the field. Each request must introduce a diagnostic at the expected file, record, field, severity and code. Additional diagnostics remain visible in `observed`.

For deltas, pass `{ receiverSnapshot }` as the third argument to check references against a receiver. A missing target produces a `missing_reference` error. Standalone delta checks produce an `unresolved_reference` warning instead. An existing warning at that location cannot establish a new failure.

A successful result means fixture setup succeeded. Store `data.artifact` separately with its source revision and `data.violations` for repeat delivery. An invalid source yields `invalid_fixture_source`. Missing, conflicting or ineffective targets yield `fixture_setup_failed` without an artifact. If rechecking missed a requested diagnostic, compare `expected` and `observed` on the failed result.

## Fix one student among 500

School overrides use zero-based positions within the requested count. Parents are numbered in student order across the school. The following example fixes the 250th student and their parent. The generator fills in missing values and updates links to the chosen IDs.

```ts
import {
  createRecords, generateBaseline, generateStudents, generateParents, generateStaff, createCourse
} from "@nicelion/oneroster-generator";

const baseline = generateBaseline({
  schools: [{
    sourcedId: "east",
    counts: { students: 500, parentsPerStudent: 1 },
    overrides: {
      students: [{ index: 249, sourcedId: "0017", grade: "12",
        givenName: "Alex", familyName: "Lee", email: "A.Lee@example.org" }],
      parents: [{ index: 249, givenName: "Ada" }]
    }
  }]
});
if (!baseline.valid) throw Error(JSON.stringify(baseline.diagnostics));

const student = generateStudents({
  school: "east", count: 1, grade: "10", parentsPerStudent: 0,
  classIds: ["class-1-1"], overrides: [{ index: 0, givenName: "Sam" }]
});
const arrival = createRecords(baseline.data, student, "2025-10-01");
if (!arrival.valid) throw Error(JSON.stringify(arrival.diagnostics));

const parent = generateParents({ school: "east", count: 1, studentIds: ["0017"] });
const staff = generateStaff({ school: "east", count: 1, role: "aide" });
const course = createCourse({ orgSourcedId: "east", title: "Studio Art" });
for (const operation of [parent, staff, course]) {
  // Each example starts from the same roster.
  const result = createRecords(arrival.data, operation, "2025-10-02");
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
}
```

Use `students`, `parents`, `teachers`, and `admins` override lists for baseline generation. Each entry can fix the sourced ID, given and family names, email and username. Students also accept a grade offered by their school. Teachers accept [subject preferences and fixed assignments](#assign-teachers-to-sections). Duplicate or out-of-range positions, conflicting IDs and rejected address collisions return diagnostics. Explicit addresses never receive an automatic suffix. Supplying a name still consumes its random draw, keeping the following names stable.

## Create individual records

`createRecords` accepts a snapshot or a complete bulk roster with effective settings and optional historical reservations. The settings identify schools by sourced ID. It returns a detached roster, settings and updated reservations. Pass that result to the next call to build on the same records. This low-level function does not commit a revision.

Student arrivals use the school parent count unless overridden. Only requested classes receive enrollments. An effective date starts each new role and enrollment, and the latest active class term supplies the enrollment end date. A parent arrival links each new parent and each listed student in both directions. Student, parent and staff requests accept indexed overrides within their own count.

For other entities use `createOrganization` for a district, `createSchool`, `createSchoolYear`, `createTerm`, `createCourse`, `createClass`, `createRole` or `createEnrollment`. Supply authored bulk fields, including existing references and any assignment dates. The builder determines the organization or session type. Omit `sourcedId` to allocate an ID. Each builder returns a JSON-serializable request. Applying it checks the complete file set before returning records.

## Transfer a student or change classes

Use a saved snapshot to keep the same user ID, username and email during a move.

```ts
import { applyScenario, generateBaseline } from "@nicelion/oneroster-generator";

const source = unwrap(generateBaseline({ schools: [{ sourcedId: "east" }, { sourcedId: "west" }] }));
const preview = unwrap(applyScenario(source, {
  effectiveDate: "2025-10-01",
  modifiedAt: "2025-10-01T12:00:00.000Z",
  operations: [{
    kind: "school-transfer", userId: "student-1", sourceSchoolId: "east",
    destinationSchoolId: "west", destinationClassIds: ["class-2-1"]
  }]
}));
console.log(preview.changes, preview.createdIds);
```

The transfer ends active student roles and active class assignments at East. It changes the primary school to West and creates a new primary student role. Omit `destinationClassIds` or pass `[]` to start without classes. A return transfer preserves the dates of the previous East membership and makes that old primary role secondary.

Use `{ kind: "class-placement", userId, schoolId, role, classIds }` to place an active student or eligible staff member in one or more classes. Use `{ kind: "class-enrollment-change", userId, sourceEnrollmentId, destinationClassId }` to end one active student enrollment and start another in the same school.

Starts are inclusive and ends are exclusive. Each chosen class must have a term covering the effective date at the selected school. New enrollments run to the latest end among terms active that day. Duplicate classes, overlapping enrollments for the same role, multiple transfers for one student and ending an assignment on its start date fail the whole scenario.

## Review and commit an access change

```ts
import { createDistrict, type Result } from "@nicelion/oneroster-generator";

function unwrap<T>(result: Result<T>): T {
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  return result.data;
}

const session = unwrap(createDistrict());
const userId = session.current.roster.files["users.csv"]!.rows[0]!.sourcedId;
const proposal = unwrap(session.preview({
  effectiveDate: "2025-10-02",
  modifiedAt: "2025-10-02T12:00:00.000Z",
  operations: [{ kind: "access", userId, enabledUser: "false" }]
}));
console.log(proposal.changes, proposal.summary["users.csv"]);
const saved = unwrap(session.commit(proposal));
```

Use `applyScenario(snapshot, scenario)` for the same preview without a session. Discarding it has no effect. An access change preserves roles and enrollments. Choose an existing user and a different setting only once per batch. Supply a calendar date and a UTC timestamp with milliseconds. Neither can precede the corresponding value on the source revision.

Each preview includes resolved operations and newly reserved IDs in input order. Counts include unchanged records. Comparison ignores object key order and preserves list order. The proposed snapshot retains each changed row's latest timestamp separately from the bulk data.

Commit replays the entire scenario against the exact source revision and checks the complete proposal. A different branch can have the same revision number and still cause `stale_preview`. An inconsistent proposal causes `altered_preview`. Use `session.apply(scenario)` for immediate commit. Any failed operation or full roster validation leaves the session, settings and ID reservations unchanged.

### Review and replay a group

`selectUsers(roster, selection, effectiveDate)` resolves a group on a complete bulk roster. For a specific operation, use its preview to include operation eligibility and any earlier changes in the same scenario.

```ts
const district = unwrap(createDistrict({
  schools: [{ sourcedId: "east", grades: ["09"], counts: { students: 10 } }]
}));
const group = unwrap(district.preview({
  effectiveDate: "2025-10-02",
  modifiedAt: "2025-10-02T12:00:00.000Z",
  operations: [{
    kind: "access", enabledUser: "false",
    users: { schoolId: "east", role: "student", grade: "09", count: 2, seed: 7 }
  }]
}));
console.log(group.resolvedOperations, group.changes);
const replay = { ...group.scenario, operations: group.resolvedOperations };
const snapshot = unwrap(district.commit(group));
```

Save `replay` with the source revision and resulting snapshot. Each selection contains both the criteria and ordered `resolvedIds`. Applying it to the same starting records recomputes the selection and rejects any difference with `selection_mismatch`.

Use `ids: ["001", "002"]` in place of `count` and `seed` to preserve explicit order. Each person must have a role active on the effective date, including its start and excluding its end. Optional `orgId`, `schoolId` and `role` must match the same assignment. A school must be a school organization. The optional grade matches any grade on the user.

Grade advancement samples only students whose current grades all have a next grade. Explicitly selecting a student in the final grade returns `graduation_required`. Use a separate scenario to delete a selected user or active membership after advancement, graduation or departure.

For the web departure picker, use `{ schoolId: "east", role: "student", grade: "09", count: 2, order: "sourcedId" }`. This selects the first two eligible IDs in ascending UTF-16 order. The submitted criteria and the resolved IDs survive replay. To sample instead, replace `order` with an integer `seed`.

Sampling for access excludes users already at the requested setting. Eligible IDs are sorted by UTF-16 code units, then ranked by ascending SHA-256 digest of UTF-8 `JSON.stringify(["oneroster-selection-v1", seed, id])`. Take the first `count` people without replacement. Duplicate IDs, ineligible explicit choices and insufficient candidates fail the whole scenario.

### Create a school and admit five students

Use a temporary name to reference the new school before you know its sourced ID.

```ts
import { createDistrict, generateStudents, openDistrict, type Result } from "@nicelion/oneroster-generator";

function unwrap<T>(result: Result<T>) {
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  return result.data;
}

const district = unwrap(createDistrict({ defaults: { counts: { parentsPerStudent: 0 } } }));
const preview = unwrap(district.preview({
  effectiveDate: "2025-10-01",
  modifiedAt: "2025-10-01T12:00:00.000Z",
  operations: [
    { kind: "create-school", ref: "newWest", name: "West Annex", abbreviation: "WA" },
    generateStudents({ school: { ref: "newWest" }, count: 5 })
  ]
}));
console.log(preview.summary, preview.resolvedOperations, preview.createdIds);
const saved = unwrap(district.commit(preview));
const resumed = unwrap(openDistrict(JSON.parse(JSON.stringify(saved))));
```

The new school belongs to the current district and inherits its defaults. Supply an abbreviation if templates need one. Omit `sourcedId` for automatic allocation. This scenario adds five users and five dated student roles without generating a class schedule. The resolved school operation and arrivals carry the permanent school ID. Keep the original scenario for commit and the resolved operations for replay against the same source.

A string identifies a saved record. A `{ ref: "name" }` object identifies one earlier creation in this batch. Arrival schools and transfer destinations accept school references. In `create-school-year`, set `ref` on the year or individual terms. A `copy-class-schedule` destination with `kind: "created"` accepts an optional `yearId: { ref: "next" }` and named terms such as `destinationTerms: [{ ref: "fall" }]` alongside zero-based indexes.

Names share one namespace and expire at the end of the scenario. Missing or forward references produce `unknown_reference`, repeated declarations produce `duplicate_reference`, and an incompatible entity produces `wrong_reference_kind`. All three reject the entire batch.
