import { writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { createOneRoster } from "@nicelion/oneroster";
import { unzipSync } from "fflate";
import { join } from "node:path";
const directory = process.argv[2];
assert.ok(directory, "Pass an existing output directory");
const approved = {
  "gradebook-bulk.zip": "ae8916b2d1225b0c8fd11af25d000f444d16ff6971fd90bb9b01167a3c803487",
  "gradebook-delta.zip": "1f8648906694b5c3622c5a9f5ce0ffd1ebbea626be571fd99ed189fbbc424918",
  "resources-bulk.zip": "ac11ae0ef903a3f29caab37eef6a078a8caed529498764879965853bc3b6375f",
  "resources-delta.zip": "ca8fcf8303385837f6e7a4d321adb0117cf826848843c0793dcce02fac5d1bd1",
  "rostering-bulk.zip": "f675b561925b834bfbfa9dee17c2db4a1363502731039f3853c327232f081492",
  "rostering-delta.zip": "2e0df9a2cc635b1db314fc81fe887d7f4c7cda379c653171fec9278406ff2b01",
};
const api = createOneRoster({ version: "1.2" });
const schoolSourcedId = "school",
  orgSourcedId = schoolSourcedId,
  courseSourcedId = "course",
  classSourcedId = "class",
  userSourcedId = "pupil";
const roster = {
  orgs: [{ sourcedId: schoolSourcedId, name: "Synthetic School", type: "school" }],
  academicSessions: [
    {
      sourcedId: "term",
      title: "Fall",
      type: "term",
      startDate: "2025-09-01",
      endDate: "2025-12-31",
      schoolYear: "2026",
    },
  ],
  courses: [{ sourcedId: courseSourcedId, title: "Science", orgSourcedId }],
  classes: [
    {
      sourcedId: classSourcedId,
      title: "Science A",
      classType: "scheduled",
      courseSourcedId,
      schoolSourcedId,
      termSourcedIds: ["term"],
    },
  ],
  users: [
    {
      sourcedId: userSourcedId,
      enabledUser: true,
      username: "demo01",
      givenName: "Synthetic",
      familyName: "Student",
      primaryOrgSourcedId: orgSourcedId,
    },
  ],
  roles: [
    {
      sourcedId: "role",
      userSourcedId,
      orgSourcedId,
      roleType: "primary",
      role: "student",
      userProfileSourcedId: "profile",
    },
  ],
  enrollments: [{ sourcedId: "enrollment", classSourcedId, schoolSourcedId, userSourcedId, role: "student" }],
  demographics: [{ sourcedId: userSourcedId, sex: "unspecified" }],
  userProfiles: [
    {
      sourcedId: "profile",
      userSourcedId,
      profileType: "student",
      vendorId: "sample",
      credentialType: "username",
      username: "demo01",
    },
  ],
};
const resourceSourcedId = "book";
const resources = {
  resources: [
    {
      sourcedId: resourceSourcedId,
      title: "Science Book",
      roles: ["student", "teacher"],
      vendorResourceId: "0001",
      importance: "primary",
    },
  ],
  classResources: [{ sourcedId: "classBook", title: "Class text", classSourcedId, resourceSourcedId }],
  courseResources: [{ sourcedId: "courseBook", title: "Course text", courseSourcedId, resourceSourcedId }],
  userResources: [{ sourcedId: "pupilBook", userSourcedId, orgSourcedId, classSourcedId, resourceSourcedId }],
};
const lineItemSourcedId = "lab",
  resultSourcedId = "result",
  scoreScaleSourcedId = "scale";
const objective = { source: "case", learningObjectiveId: "urn:uuid:91ce9b18-84b2-4c8e-a57b-71caa01abd96" };
const gradebook = {
  categories: [{ sourcedId: "labs", title: "Labs", weight: 100 }],
  lineItems: [
    {
      sourcedId: lineItemSourcedId,
      title: "Water",
      assignDate: "2025-10-01",
      dueDate: "2025-10-10",
      classSourcedId,
      categorySourcedId: "labs",
      academicSessionSourcedId: "term",
      schoolSourcedId,
      resultValueMin: 0,
      resultValueMax: 10,
    },
  ],
  results: [
    {
      sourcedId: resultSourcedId,
      lineItemSourcedId,
      studentSourcedId: userSourcedId,
      scoreStatus: "fully graded",
      score: 9,
      scoreDate: "2025-10-11",
      classSourcedId,
    },
  ],
  scoreScales: [
    {
      sourcedId: scoreScaleSourcedId,
      title: "Grades",
      type: "letters",
      orgSourcedId,
      courseSourcedId,
      classSourcedId,
      scoreScaleValue: [
        { left: "A", right: "9-10" },
        { left: "B", right: "0-8" },
      ],
    },
  ],
  lineItemScoreScales: [{ sourcedId: "itemScale", lineItemSourcedId, scoreScaleSourcedId }],
  resultScoreScales: [{ sourcedId: "resultScale", resultSourcedId, scoreScaleSourcedId }],
  lineItemLearningObjectiveIds: [{ sourcedId: "itemObjective", lineItemSourcedId, ...objective }],
  resultLearningObjectiveIds: [{ sourcedId: "resultObjective", resultSourcedId, ...objective, score: 9 }],
};
assert.equal(Object.keys({ ...roster, ...resources, ...gradebook }).length, 21);
for (const [area, extras] of Object.entries({ rostering: {}, resources, gradebook })) {
  for (const mode of ["bulk", "delta"]) {
    const stamp = mode === "delta" ? { status: "active", dateLastModified: "2025-10-12T12:00:00.000Z" } : {};
    const files = Object.fromEntries(
      Object.entries({ ...roster, ...extras }).map(([k, rows]) => [
        k + ".csv",
        { mode, rows: rows.map((row) => ({ ...row, ...stamp })) },
      ]),
    );
    const check = (r) => {
      assert.equal(r.valid, true, JSON.stringify(r.diagnostics));
      assert.deepEqual(r.diagnostics, []);
      return r.data;
    };
    const bytes = check(api.write({ files }, "zip"));
    const name = area + "-" + mode + ".zip";
    check(api.validate(bytes));
    const parsed = check(api.parse(bytes));
    assert.deepEqual(Object.keys(parsed.files).sort(), Object.keys(files).sort());
    assert.deepEqual(check(api.write(parsed)), check(api.write({ files })));
    const members = unzipSync(bytes);
    const hash = createHash("sha256");
    for (const key of Object.keys(members).sort()) hash.update(members[key]);
    assert.equal(hash.digest("hex"), approved[name], name + " differs from the checked CSVs");
    writeFileSync(join(directory, name), bytes, { flag: "wx" });
    console.log(name, Object.keys(files).length, "data files");
  }
}
