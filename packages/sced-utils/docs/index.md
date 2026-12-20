---
slug: /sced-utils
---

# SCED utilities

Use `@nicelion/sced-utils` to look up subject areas and course titles from the School Courses for the Exchange of Data (SCED) catalog.

```sh
pnpm add @nicelion/sced-utils
```

Pass codes as strings to preserve leading zeros. The subject-specific import loads the courses for subject area `01`.

```ts
import { getSubjectArea } from "@nicelion/sced-utils";
import { getCourse } from "@nicelion/sced-utils/courses/01";

getSubjectArea("01")?.name; // "English Language and Literature"
getCourse("01001")?.title; // "English/Language Arts I (9th grade)"
```

Use `listCourses()` to browse all current courses in ascending code order. Each call returns a new array of the same frozen records used by `getCourse`.

```ts
import { listCourses } from "@nicelion/sced-utils/courses/all";

const mathematics = listCourses().filter(course => course.code.startsWith("02"));
```

For the full catalog import and details on bundle size, see `packages/sced-utils/README.md` in the repository.
