---
slug: /library/files
sidebar_position: 8
---

# Supported files and relationships

Use the exact filenames below as keys in `files` and entries in `requiredFiles`. The `DataFilename` type covers all 21 data files. The manifest travels separately.

## Manifest

An incoming `manifest.csv` has the headers `propertyName,value`, the version properties `manifest.version` (`1.0`) and `oneroster.version` (`1.2`), and one declaration per data file. Drop the `.csv` suffix to find the declaration. For instance, `file.classResources` describes `classResources.csv`. Each declaration is `bulk`, `delta`, or `absent`.

The [writer](./writing.md) creates these properties for you. When importing hand-built CSVs, use the column names and order in the [CSV binding tables](https://www.imsglobal.org/spec/oneroster/v1p2/bind/csv/). Keep columns for optional fields even when all their cells are blank.

## Rostering

| File | What it represents and how it connects |
| --- | --- |
| `orgs.csv` | Districts, schools, and other organizations. `parentSourcedId` links a child to its parent. |
| `academicSessions.csv` | School years, terms, semesters, and grading periods. Sessions can have a parent session. |
| `courses.csv` | Course offerings owned by an organization, optionally linked to a school year. |
| `classes.csv` | Sections of a course at a school. Supply at least one entry in `termSourcedIds`. |
| `users.csv` | People, their identifiers, and optional links to agents and a primary organization. |
| `roles.csv` | User assignments at organizations. Each bulk user needs a role. Only one role can be primary per user and organization. |
| `userProfiles.csv` | Vendor profiles for users. A role can link to a profile for the same user. |
| `demographics.csv` | A user's demographic fields. The row uses the user's own `sourcedId`. |
| `enrollments.csv` | A user's dated membership in a class at a school. Only teachers can have a `primary` flag. |

For classes and courses, pair each `subjects` entry with a `subjectCodes` entry at the same index. Use an organization of type `school` for a `schoolSourcedId`. See [working with typed records](./records.md) for a user and role lookup.

## Resources

| File | What it represents and how it connects |
| --- | --- |
| `resources.csv` | Materials with a vendor resource identifier and a list of permitted roles. |
| `classResources.csv` | Links a resource to a class. |
| `courseResources.csv` | Links a resource to a course. |
| `userResources.csv` | Links a resource to a user, optionally in an organization or class. |

To assign a book, reference its OneRoster `sourcedId` on the assignment. Keep the vendor's identifier separate and unique within that vendor.

```ts
import { createOneRoster } from "@nicelion/oneroster";
import { generateFileSet } from "@nicelion/oneroster-generator";

const result = generateFileSet({ seed: 42 });
if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
const roster = result.data;
const section = roster.files["classes.csv"]?.rows[0];
if (!section) throw new Error("Expected a class");

const api = createOneRoster({ version: "1.2" });
const books = api.write({
  files: {
    ...roster.files,
    "resources.csv": {
      mode: "bulk",
      rows: [{
        sourcedId: "book-1", title: "Field Guide", roles: ["student", "teacher"],
        vendorId: "lake-books", vendorResourceId: "0007"
      }]
    },
    "classResources.csv": {
      mode: "bulk",
      rows: [{
        sourcedId: "assignment-1", classSourcedId: section.sourcedId,
        resourceSourcedId: "book-1"
      }]
    }
  }
});
if (!books.valid) throw new Error(JSON.stringify(books.diagnostics));
```

## Gradebook

| File | What it represents and how it connects |
| --- | --- |
| `categories.csv` | Assignment groups with optional integer weights from 0 to 100. |
| `lineItems.csv` | Assignments linked to a category, class, academic session, and school. |
| `results.csv` | A student's score and grading status for a line item. |
| `scoreScales.csv` | Score mappings for an organization, course, and class. |
| `lineItemScoreScales.csv` | Links a line item to a scale. |
| `resultScoreScales.csv` | Links a result to a scale. |
| `lineItemLearningObjectiveIds.csv` | Associates a learning objective with a line item. |
| `resultLearningObjectiveIds.csv` | Associates a learning objective with a result. |

For a CASE objective, set `source: "case"` and use a UUID URN such as `urn:uuid:91ce9b18-84b2-4c8e-a57b-71caa01abd96`.

### Record a score for an existing assignment

Suppose the receiver already has a student and a line item. A result delta can reference those IDs. To validate score bounds locally, include the actual line item with its minimum and maximum in the exchange.

```ts
import { createOneRoster } from "@nicelion/oneroster";

const api = createOneRoster({
  version: "1.2",
  receiverSnapshot: {
    files: {
      "users.csv": { rows: [{ sourcedId: "user-7" }] },
      "lineItems.csv": { rows: [{ sourcedId: "lab-1" }] }
    }
  }
});

const grades = api.write({
  files: {
    "results.csv": {
      mode: "delta",
      rows: [{
        sourcedId: "result-7", lineItemSourcedId: "lab-1", studentSourcedId: "user-7",
        score: 9.5, scoreStatus: "fully graded", scoreDate: "2026-10-11",
        late: false, status: "active", dateLastModified: "2026-10-11T15:00:00.000Z"
      }]
    }
  }
}, "zip");
if (!grades.valid) throw new Error(JSON.stringify(grades.diagnostics));
```
