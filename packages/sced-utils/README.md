# `@nicelion/sced-utils`

TypeScript lookups for subject areas and course titles from **SCED 13.0**. The package provides ESM with no runtime dependencies.

```typescript
import { getSubjectArea, scedVersion } from "@nicelion/sced-utils";
import { course01001, getCourse as getEnglishCourse } from "@nicelion/sced-utils/courses/01";
import { getCourse } from "@nicelion/sced-utils/courses/all";

scedVersion;                    // "13.0"
getSubjectArea("01")?.name;      // "English Language and Literature"
getSubjectArea("01001")?.name;   // "English Language and Literature"
course01001.title;              // "English/Language Arts I (9th grade)"
getEnglishCourse("01001");       // { code: "01001", title: "English/Language Arts I (9th grade)" }
getCourse("02052")?.title;       // "Algebra I"
```

Pass codes as strings with leading zeros intact. `getSubjectArea` accepts a two-digit subject area code or uses the first two digits of a five-digit course code, even if the course is absent from the catalog. `getCourse` accepts an exact five-digit code and returns `undefined` if it is absent from the imported catalog. The package exports readonly `SubjectArea` and `Course` types.

Use `listCourses()` to browse all current courses in ascending code order. Each call returns a new array of the same frozen records used by `getCourse`.

```ts
import { listCourses } from "@nicelion/sced-utils/courses/all";

const mathematics = listCourses().filter(course => course.code.startsWith("02"));
```

## Choosing an import

- Use `@nicelion/sced-utils` for subject labels and the catalog version. This entry point loads zero course records.
- Use `@nicelion/sced-utils/courses/<subject>` to look up codes within one subject area. Replace `<subject>` with the two-digit code, such as `01`.
- Import a named record such as `course01001` from its subject module for a code known at build time. An ESM bundler can retain just that record.
- Use `@nicelion/sced-utils/courses/all` for runtime lookup across all 24 current subject areas.

| Import | Course records | Minified bytes | Gzipped bytes |
| --- | ---: | ---: | ---: |
| Subject lookup | 0 | 1,666 | 661 |
| Single course `01001` | 1 | 96 | 116 |
| Runtime lookup in subject `01` | 101 | 8,056 | 1,884 |
| Runtime lookup across all courses | 1,791 | 143,189 | 27,011 |

Run `pnpm --filter @nicelion/sced-utils check:bundles` to pack the built package, check the public imports and types from a temporary consumer, and report minified and gzipped sizes with esbuild. The check also verifies which course records and subject modules each import retains.

## Catalog source

The package includes 1,791 current course codes and titles from the national SCED catalog maintained by the National Forum on Education Statistics and NCES. Subject area names follow the official SCED Finder, with the workbook determining which areas have current courses. [NCES SCED release page](https://ies.ed.gov/use-work/non-data-collection-program/nfes-national-forum-education-statistics/school-courses-exchange-data-sced) · [SCED 13.0 workbook](https://ies.ed.gov/sites/default/files/national-forum-education-statistics-nfes/document/2025/11/SCEDv13File_508.xlsx) · [SCED Finder](https://nces.ed.gov/scedfinder/Home/Browse?AspxAutoDetectCookieSupport=1)

To regenerate the checked-in catalog, download the linked workbook and run this command from the workspace root with Python 3.10 or newer. The generator checks the workbook's SHA-256 and reads its `SCED 13.0` worksheet.

```bash
python3 packages/sced-utils/scripts/generate-catalog.py /path/to/SCEDv13File_508.xlsx
```
