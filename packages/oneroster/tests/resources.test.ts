import { expect, expectTypeOf, it } from "vitest";
import { createOneRoster, type RecordId } from "../src/index.js";

const api = createOneRoster({ version: "1.2" });
const resource = { sourcedId: "book", vendorResourceId: "00123" };

it("writes resource columns in binding order and reads role lists and vendor IDs", () => {
  const result = api.write({
    files: {
      "resources.csv": {
        mode: "bulk",
        rows: [
          {
            ...resource,
            roles: ["administrator", "student", "ext:reader"],
            importance: "primary",
            vendorId: "007",
            applicationId: "09"
          },
          { sourcedId: "guide", vendorResourceId: "00234" }
        ]
      }
    }
  });
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  expect(result.data[1]?.content).toContain(
    "sourcedId,status,dateLastModified,vendorResourceId,title,roles,importance,vendorId,applicationId"
  );
  expect(result.data[1]?.content).toContain('book,,,00123,,"administrator,student,ext:reader",primary,007,09');
  const parsed = api.parse(result.data);
  if (!parsed.valid) throw Error(JSON.stringify(parsed.diagnostics));
  expect(parsed.data.files["resources.csv"]?.rows).toMatchObject([
    { ...resource, roles: ["administrator", "student", "ext:reader"], vendorId: "007", applicationId: "09" },
    { roles: [] }
  ]);
});

it("rejects an authored role extension containing a list separator", () => {
  const result = api.validate({
    files: { "resources.csv": { mode: "bulk", rows: [{ ...resource, roles: ["ext:reader,student"] }] } }
  });
  expect(result.diagnostics).toContainEqual(
    expect.objectContaining({ code: "invalid_field", field: "roles", record: 2 })
  );
});

const section = { sourcedId: "link1", classSourcedId: "class", resourceSourcedId: "book" };
const course = { sourcedId: "link2", courseSourcedId: "course", resourceSourcedId: "book" };
const user = {
  sourcedId: "link3",
  userSourcedId: "student",
  orgSourcedId: "school",
  classSourcedId: "class",
  resourceSourcedId: "book"
};

it("exchanges delta assignments with optional titles and branded references", () => {
  const delta = { status: "active", dateLastModified: "2024-10-01T12:00:00.000Z" } as const;
  const result = api.write({
    files: {
      "resources.csv": { mode: "delta", rows: [{ ...delta, ...resource }] },
      "classResources.csv": { mode: "delta", rows: [{ ...delta, ...section }] },
      "courseResources.csv": { mode: "delta", rows: [{ ...delta, ...course }] },
      "userResources.csv": { mode: "delta", rows: [{ ...delta, ...user }] }
    }
  });
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  const csv = Object.fromEntries(result.data.map(({ name, content }) => [name, content]));
  expect(csv["classResources.csv"]).toContain("dateLastModified,title,classSourcedId,resourceSourcedId");
  expect(csv["courseResources.csv"]).toContain("dateLastModified,title,courseSourcedId,resourceSourcedId");
  expect(csv["userResources.csv"]).toContain(
    "dateLastModified,userSourcedId,orgSourcedId,classSourcedId,resourceSourcedId"
  );
  const parsed = api.parse(result.data);
  if (!parsed.valid) throw Error(JSON.stringify(parsed.diagnostics));
  expect(parsed.data.manifest).toMatchObject({
    "file.resources": "delta",
    "file.classResources": "delta",
    "file.courseResources": "delta",
    "file.userResources": "delta"
  });
  const link = parsed.data.files["userResources.csv"]!.rows[0]!;
  expect(link).toMatchObject({ ...delta, ...user });
  expectTypeOf(link.resourceSourcedId).toEqualTypeOf<RecordId<"resources">>();
  expectTypeOf(link.classSourcedId).toEqualTypeOf<RecordId<"classes"> | undefined>();
});

it("checks every bulk assignment reference, including optional organization and class links", () => {
  const result = api.validate({
    files: {
      "classResources.csv": { mode: "bulk", rows: [section] },
      "courseResources.csv": { mode: "bulk", rows: [course] },
      "userResources.csv": { mode: "bulk", rows: [user] }
    }
  });
  const missing = result.diagnostics.filter((d) => d.code === "missing_reference");
  expect(missing.map((d) => [d.file, d.field])).toEqual(expect.arrayContaining([
    ["classResources.csv", "classSourcedId"],
    ["classResources.csv", "resourceSourcedId"],
    ["courseResources.csv", "courseSourcedId"],
    ["courseResources.csv", "resourceSourcedId"],
    ["userResources.csv", "userSourcedId"],
    ["userResources.csv", "orgSourcedId"],
    ["userResources.csv", "classSourcedId"],
    ["userResources.csv", "resourceSourcedId"]
  ]));
});

it("requires distinct resource identifiers within each known vendor", () => {
  const result = api.validate({
    files: {
      "resources.csv": {
        mode: "bulk",
        rows: [
          { ...resource, vendorId: "a" },
          { ...resource, sourcedId: "other", vendorId: "b" },
          { ...resource, sourcedId: "duplicate", vendorId: "a" }
        ]
      }
    }
  });
  expect(result.diagnostics).toEqual([
    expect.objectContaining({ code: "duplicate_id", field: "vendorResourceId", record: 4 })
  ]);
});
