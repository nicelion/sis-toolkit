---
slug: /ingestion-harness
---

# Local ingestion harness

Use the local web app to simulate a district publishing synthetic rosters to a separate receiving application. The harness saves district profiles, roster revisions, and export ZIPs in a local SQLite database.

1. Run `pnpm install` and `pnpm dev` from the workspace root, then open [the harness](http://127.0.0.1:5173).
2. Create a district, add schools, and set the academic calendar. Before generating the baseline, [plan teacher workloads](#plan-teacher-workloads-before-generating-a-baseline) if you want to limit the number of classes per teacher. Save the profile.
3. Open **Roster exports** and select **Generate baseline** to save the first roster snapshot.
4. To make a dated change, open **Roster changes**, pick an effective date, and preview the scenario before saving a revision.
5. Open **Roster exports** to create a complete bulk ZIP for the saved revision. You can download the same ZIP again from **Export history**.

The `apps/web/README.md` file in your checkout covers district settings, database configuration, and custom export options.

## Schedule students before generating a baseline

Open **School details** and set **Periods per day** (default 8). Under **When student schedules conflict**, choose **Add periods** to extend the day or **Add sections** to try another section within the day. **Skip conflicting enrollments** drops automatic placements that do not fit. **Stop and report** blocks saving an unresolved plan. **Allow student conflicts** deliberately permits double-booking students.

Choose **Save course plan**. The generator checks overlapping term dates and keeps teachers free of conflicts in every mode. To inspect the export, filter `enrollments.csv` by student and match each `classSourcedId` to `sourcedId` in `classes.csv`. Compare `periods` and `termSourcedIds` across those classes.

## Plan teacher workloads before generating a baseline

The generator fills student seats first, then assigns teachers to the final set of classes. Try this with a new school to see how an extra section changes staffing.

1. In **District settings**, set **Students** to 11 and **Teachers** to 1. This is the starting teacher count.
2. Open **School details**. Keep one course, name it Local History and set **Class target** to 3.
3. Set **Courses per student** to 1 and **Maximum class size** to 3. Choose **Add sections** under **When classes fill up**. The preview shows **4 classes planned** because three sections can seat only nine students.
4. Set **Maximum classes per teacher** to 2. Under **When teachers reach capacity**, choose **Add teachers**. The preview now shows **2 teachers planned**.
5. Select **Save course plan**, open **Roster exports** and select **Generate baseline**. Choose **Create complete Bulk export** and download the ZIP.
6. In `enrollments.csv`, filter to `role=teacher`. Each of two distinct `userSourcedId` values should appear twice. Filter to `role=student` and group by `classSourcedId` to see section sizes of 3, 3, 3 and 2.

| When teachers reach capacity | Generator policy | Result in this example |
| --- | --- | --- |
| Automatic | `error` with a maximum, otherwise `skip` | Reports the shortage with the two-class limit. |
| Stop and report | `error` | Requires a change to the plan before saving. |
| Allow extra classes | `overload` | The original teacher covers all four classes. |
| Add teachers | `add-teachers` | Two teachers cover two classes each. |
| Leave classes unstaffed | `skip` | Two classes keep their students without a teacher. |

Leave **Maximum classes per teacher** blank for unlimited classes. With **Automatic** and no maximum, a school with zero teachers keeps all classes unstaffed. These settings apply when you generate the baseline. They do not change an existing roster snapshot.

For subject preferences or fixed assignments, use the [generator configuration](../../../packages/oneroster-generator/docs/index.md#assign-teachers-to-sections).
